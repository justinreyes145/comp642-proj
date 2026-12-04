BEGIN;

-- Install enforcement after the demo fixture migrations have run.
CREATE OR REPLACE FUNCTION public.guard_event_start()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    checked_at timestamptz := clock_timestamp();
BEGIN
    IF OLD.starts_at <= checked_at THEN
        RAISE check_violation USING
            CONSTRAINT = 'event_start_locked',
            MESSAGE = 'The start time is locked once an event starts.';
    END IF;
    IF NEW.starts_at <= checked_at THEN
        RAISE check_violation USING
            CONSTRAINT = 'event_future_start_required',
            MESSAGE = 'Choose a future start time when rescheduling.';
    END IF;
    RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER guard_event_start
BEFORE UPDATE OF starts_at ON public.events
FOR EACH ROW WHEN (OLD.starts_at IS DISTINCT FROM NEW.starts_at)
EXECUTE FUNCTION public.guard_event_start();

CREATE OR REPLACE FUNCTION public.purchase_tickets(
    buyer_id integer,
    requested_ticket_type_id integer,
    requested_quantity integer,
    expected_unit_price numeric,
    simulate_payment_failure boolean
)
RETURNS TABLE (
    order_id integer,
    event_id integer,
    ticket_type_id integer,
    quantity integer,
    quantity_remaining integer,
    total numeric
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    ticket record;
    created_order_id integer;
    remaining integer;
    amount_due numeric;
BEGIN
    IF requested_quantity IS NULL OR requested_quantity NOT BETWEEN 1 AND 10 THEN
        RAISE check_violation USING
            CONSTRAINT = 'checkout_invalid_quantity',
            MESSAGE = 'Choose a ticket quantity from 1 to 10.';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.users WHERE id = buyer_id AND role = 'customer') THEN
        RAISE check_violation USING
            CONSTRAINT = 'checkout_customer_required',
            MESSAGE = 'Customer access required.';
    END IF;

    -- Keep the inventory and start time stable until payment and stock changes commit.
    SELECT t.id, t.event_id, t.price, t.quantity_remaining, e.starts_at
    INTO ticket
    FROM public.ticket_types AS t
    JOIN public.events AS e ON e.id = t.event_id
    WHERE t.id = requested_ticket_type_id
    FOR UPDATE OF t
    FOR SHARE OF e;

    IF NOT FOUND THEN
        RAISE check_violation USING
            CONSTRAINT = 'checkout_ticket_not_found', MESSAGE = 'Ticket type not found.';
    END IF;
    IF ticket.starts_at <= clock_timestamp() THEN
        RAISE check_violation USING
            CONSTRAINT = 'checkout_sales_closed', MESSAGE = 'Ticket sales are closed for this event.';
    END IF;
    IF ticket.price IS DISTINCT FROM expected_unit_price OR ticket.quantity_remaining < requested_quantity THEN
        RAISE check_violation USING
            CONSTRAINT = 'checkout_quote_conflict',
            MESSAGE = CASE WHEN ticket.price IS DISTINCT FROM expected_unit_price
                THEN 'The ticket price changed. Review the current price before buying.'
                ELSE 'Not enough tickets available for that quantity.'
            END,
            DETAIL = json_build_object('unit_price', ticket.price::text, 'quantity_remaining', ticket.quantity_remaining)::text;
    END IF;

    amount_due := ticket.price * requested_quantity;
    INSERT INTO public.orders (user_id) VALUES (buyer_id) RETURNING id INTO created_order_id;
    INSERT INTO public.order_items (order_id, ticket_type_id, quantity, unit_price)
    VALUES (created_order_id, ticket.id, requested_quantity, ticket.price);

    -- Decline after creating the order rows so the failed checkout demonstrates rollback.
    IF simulate_payment_failure THEN
        RAISE check_violation USING
            CONSTRAINT = 'checkout_payment_declined', MESSAGE = 'Payment declined.';
    END IF;

    INSERT INTO public.payments (order_id, amount) VALUES (created_order_id, amount_due);
    UPDATE public.ticket_types AS t
    SET quantity_remaining = t.quantity_remaining - requested_quantity
    WHERE t.id = ticket.id
    RETURNING t.quantity_remaining INTO remaining;

    RETURN QUERY SELECT created_order_id, ticket.event_id, ticket.id, requested_quantity, remaining, amount_due;
END;
$$;

-- Use a separate service login so the API must go through the purchase function.
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ticketing_app') THEN
        CREATE ROLE ticketing_app LOGIN PASSWORD 'ticketing_app_dev';
    END IF;
END;
$$;

GRANT USAGE ON SCHEMA public TO ticketing_app;
GRANT SELECT ON public.users, public.venues, public.events, public.ticket_types,
    public.orders, public.order_items, public.payments TO ticketing_app;
GRANT INSERT ON public.users, public.events, public.ticket_types TO ticketing_app;
GRANT UPDATE (title, category, venue_id, starts_at) ON public.events TO ticketing_app;
GRANT UPDATE (name, price, capacity, quantity_remaining) ON public.ticket_types TO ticketing_app;
GRANT USAGE ON SEQUENCE public.users_id_seq, public.events_id_seq, public.ticket_types_id_seq TO ticketing_app;

REVOKE ALL ON FUNCTION public.purchase_tickets(integer, integer, integer, numeric, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.purchase_tickets(integer, integer, integer, numeric, boolean) TO ticketing_app;

COMMIT;
