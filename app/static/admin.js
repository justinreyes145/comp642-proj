// Load one dashboard table and handle its empty and error states.
async function loadAdminTable({section, path, fields, emptyMessage, label}) {
    const status = document.querySelector(`#${section}-status`);
    try {
        const response = await fetch(path);
        if (response.status === 401 || response.status === 403) {
            status.textContent = `Sign in as an administrator to view ${label}.`;
            document.querySelector("#sign-in-nav").hidden = false;
            return;
        }
        if (!response.ok) throw new Error("Dashboard request failed.");

        const entries = await response.json();
        if (entries.length === 0) {
            status.textContent = emptyMessage;
            return;
        }

        const rows = document.querySelector(`#${section}-rows`);
        for (const entry of entries) {
            const row = rows.insertRow();
            for (const field of fields) {
                row.insertCell().textContent = entry[field];
            }
        }
        document.querySelector(`#${section}-table`).hidden = false;
        status.hidden = true;
    } catch {
        status.textContent = `Could not load ${label}. Refresh the page to try again.`;
    }
}

loadAdminTable({
    section: "inventory",
    path: "/admin/inventory",
    fields: ["event_title", "ticket_type", "capacity", "quantity_remaining"],
    emptyMessage: "No ticket types have been added.",
    label: "ticket inventory",
});

loadAdminTable({
    section: "sales-by-event",
    path: "/admin/sales-by-event",
    fields: ["event_title", "tickets_sold"],
    emptyMessage: "No events have been added.",
    label: "ticket sales",
});
