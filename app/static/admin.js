// Fetch current ticket inventory and display one row per ticket type.
async function loadInventory() {
    const status = document.querySelector("#inventory-status");
    try {
        const response = await fetch("/admin/inventory");
        if (response.status === 401 || response.status === 403) {
            status.textContent = "Sign in as an administrator to view ticket inventory.";
            document.querySelector("#sign-in-nav").hidden = false;
            return;
        }
        if (!response.ok) throw new Error("Inventory request failed.");

        const inventory = await response.json();
        if (inventory.length === 0) {
            status.textContent = "No ticket types have been added.";
            return;
        }

        const rows = document.querySelector("#inventory-rows");
        for (const {event_title, ticket_type, capacity, quantity_remaining} of inventory) {
            const row = rows.insertRow();
            for (const value of [event_title, ticket_type, capacity, quantity_remaining]) {
                row.insertCell().textContent = value;
            }
        }
        document.querySelector("#inventory-table").hidden = false;
        status.hidden = true;
    } catch {
        status.textContent = "Ticket inventory could not be loaded. Refresh the page to try again.";
    }
}

loadInventory();
