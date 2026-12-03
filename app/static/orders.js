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

// Display an individual customer order.
function displayOrder(order) {
    const section = createElement("section");
    section.className = "ticket-option";
    section.id = `order-${order.id}`;

    const heading = createElement("h3", `Order #${order.id}`);

    const date = createElement(
        "p",
        `Purchase date: ${orderDate.format(new Date(order.created_at))}`
    );

    const itemsHeading = createElement("h4", "Tickets purchased");
    const itemsList = createElement("ul");

    for (const item of order.items) {
        const itemText =
            `${item.event_title} - ${item.ticket_name} × ${item.quantity} ` +
            `(${orderDollars.format(Number(item.unit_price))} each)`;

        itemsList.append(createElement("li", itemText));
    }

    const total = createElement(
        "p",
        `Total paid: ${orderDollars.format(Number(order.total))}`
    );

    section.append(heading, date, itemsHeading, itemsList, total);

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
