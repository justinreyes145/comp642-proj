// Load and display the signed-in customer's purchase history.

const ordersStatus = document.querySelector("#orders-status");
const ordersResults = document.querySelector("#orders-results");

const orderDate = new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
});

const orderDollars = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
});

// Create a DOM element using safe text content.
function createElement(tag, text) {
    const node = document.createElement(tag);
    if (text !== undefined) {
        node.textContent = text;
    }
    return node;
}

// Display the tickets as individual rows with the quantity and price aligned.
function orderItemsTable(order) {
    const wrapper = createElement("div");
    wrapper.className = "table-wrap";
    const table = createElement("table");
    table.className = "order-items";
    table.setAttribute("aria-label", `Tickets purchased for order #${order.id}`);
    const header = table.createTHead().insertRow();
    for (const title of ["Event / ticket type", "Qty", "Unit price"]) {
        const cell = createElement("th", title);
        cell.scope = "col";
        header.append(cell);
    }

    const body = table.createTBody();
    for (const item of order.items) {
        const row = body.insertRow();
        const ticketName = createElement("span", item.ticket_name);
        ticketName.className = "order-ticket-name";
        row.insertCell().append(createElement("strong", item.event_title), ticketName);
        row.insertCell().textContent = item.quantity;
        row.insertCell().textContent = orderDollars.format(Number(item.unit_price));
    }

    const footer = table.createTFoot().insertRow();
    const totalLabel = createElement("th", "Total paid");
    totalLabel.scope = "row";
    totalLabel.colSpan = 2;
    footer.append(totalLabel);
    footer.insertCell().textContent = orderDollars.format(Number(order.total));
    wrapper.append(table);
    return wrapper;
}

// Display the order number and purchase date above the ticket rows.
function displayOrder(order) {
    const section = createElement("section");
    section.className = "order-summary";
    section.id = `order-${order.id}`;

    const header = createElement("header");
    header.className = "order-header";
    header.append(
        createElement("h3", `Order #${order.id}`),
        createElement("p", `Purchase date: ${orderDate.format(new Date(order.created_at))}`)
    );
    section.append(header, orderItemsTable(order));
    return section;
}

// Retrieve orders belonging to the signed-in customer.
async function loadOrders() {
    ordersStatus.textContent = "Loading your orders...";

    try {
        const response = await fetch("/my-orders", {
            cache: "no-store",
        });

        if (response.status === 401 || response.status === 403) {
            throw new Error("Please sign in with a customer account to view your orders.");
        }

        if (!response.ok) {
            throw new Error("Unable to load your orders. Please try again.");
        }

        const orders = await response.json();

        ordersResults.replaceChildren();

        if (orders.length === 0) {
            ordersStatus.textContent = "You haven't purchased any tickets yet.";
            return;
        }

        ordersStatus.textContent =
            `You have ${orders.length} order${orders.length === 1 ? "" : "s"}.`;

        for (const order of orders) {
            ordersResults.append(displayOrder(order));
        }
        if (window.location.hash.startsWith("#order-")) {
            document.getElementById(window.location.hash.slice(1))?.scrollIntoView();
        }

    } catch (error) {
        ordersStatus.textContent = error.message;
        ordersStatus.className = "purchase-status error";
    }
}

loadOrders();
