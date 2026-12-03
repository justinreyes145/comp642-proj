const adminDollars = new Intl.NumberFormat("en-US", {style: "currency", currency: "USD"});
// Keep the calendar month from the API fixed across browser time zones.
const adminMonth = new Intl.DateTimeFormat("en-US", {month: "long", year: "numeric", timeZone: "UTC"});
const adminTabs = Array.from(document.querySelectorAll("#admin-report-tabs [role='tab']"));

// Show the selected report and keep it in the keyboard tab order.
function selectAdminTab(selectedTab) {
    for (const tab of adminTabs) {
        const selected = tab === selectedTab;
        tab.setAttribute("aria-selected", String(selected));
        tab.tabIndex = selected ? 0 : -1;
        document.getElementById(tab.getAttribute("aria-controls")).hidden = !selected;
    }
    loadSelectedReport(selectedTab.id);
}

adminTabs.forEach((tab, index) => {
    tab.addEventListener("click", () => selectAdminTab(tab));

    // Move between reports with the arrow, Home, or End keys.
    tab.addEventListener("keydown", (event) => {
        const tabIndexes = {
            ArrowLeft: (index + adminTabs.length - 1) % adminTabs.length,
            ArrowRight: (index + 1) % adminTabs.length,
            Home: 0,
            End: adminTabs.length - 1,
        };
        const nextIndex = tabIndexes[event.key];
        if (!Number.isInteger(nextIndex)) return;

        event.preventDefault();
        const nextTab = adminTabs[nextIndex];
        selectAdminTab(nextTab);
        nextTab.focus();
    });
});

// Load one dashboard table and handle its empty and error states.
async function loadAdminTable({section, path, fields, emptyMessage, label, formatters = {}, signal}) {
    const status = document.querySelector(`#${section}-status`);
    const table = document.querySelector(`#${section}-table`);
    const rows = document.querySelector(`#${section}-rows`);
    table.hidden = true;
    rows.replaceChildren();
    status.textContent = `Loading ${label}…`;
    status.hidden = false;

    try {
        const response = await fetch(path, {signal});
        if (signal?.aborted) return;
        if (response.status === 401 || response.status === 403) {
            status.textContent = `Sign in as an administrator to view ${label}.`;
            document.querySelector("#sign-in-nav").hidden = false;
            return;
        }
        if (!response.ok) throw new Error("Dashboard request failed.");

        const entries = await response.json();
        if (signal?.aborted) return;
        if (entries.length === 0) {
            status.textContent = emptyMessage;
            return;
        }

        for (const entry of entries) {
            const row = rows.insertRow();
            for (const field of fields) {
                const format = formatters[field];
                row.insertCell().textContent = format ? format(entry[field]) : entry[field];
            }
        }
        table.hidden = false;
        status.hidden = true;
    } catch {
        if (!signal?.aborted) {
            status.textContent = `Could not load ${label}. Refresh the page to try again.`;
        }
    }
}

const reportOptions = {
    "inventory-tab": {
        section: "inventory",
        path: "/admin/inventory",
        fields: ["event_title", "ticket_type", "capacity", "quantity_remaining"],
        emptyMessage: "No ticket types have been added.",
        label: "ticket inventory",
    },
    "revenue-by-event-tab": {
        section: "revenue-by-event",
        path: "/admin/revenue-by-event",
        fields: ["event_title", "ticket_revenue"],
        emptyMessage: "No events have been added.",
        label: "ticket revenue",
        formatters: {ticket_revenue: adminDollars.format},
    },
    "monthly-revenue-tab": {
        section: "monthly-revenue",
        path: "/admin/monthly-revenue",
        fields: ["month", "ticket_revenue"],
        emptyMessage: "No ticket payments have been recorded.",
        label: "monthly revenue",
        formatters: {
            month: (month) => adminMonth.format(new Date(month)),
            ticket_revenue: adminDollars.format,
        },
    },
    "top-customers-tab": {
        section: "top-customers",
        path: "/admin/top-customers",
        fields: ["customer_name", "customer_email", "tickets_purchased"],
        emptyMessage: "No customers have purchased tickets yet.",
        label: "top customers",
    },
};

const salesFilter = document.querySelector("#sales-filter");
const salesThreshold = document.querySelector("#sales-threshold");
let appliedThreshold = "";
let reportRequest;

// Fetch only the active report and cancel any request it replaces.
function loadSelectedReport(tabId) {
    reportRequest?.abort();
    reportRequest = new AbortController();
    const signal = reportRequest.signal;
    if (tabId === "sales-by-event-tab") {
        const params = appliedThreshold ? `?${new URLSearchParams({threshold: appliedThreshold})}` : "";
        loadAdminTable({
            section: "sales-by-event",
            path: `/admin/sales-by-event${params}`,
            fields: ["event_title", "tickets_sold"],
            emptyMessage: appliedThreshold ? `No events sold more than ${appliedThreshold} tickets.` : "No events have been added.",
            label: "ticket sales",
            signal,
        });
        return;
    }
    loadAdminTable({...reportOptions[tabId], signal});
}

salesFilter.addEventListener("submit", (event) => {
    event.preventDefault();
    appliedThreshold = salesThreshold.value;
    loadSelectedReport("sales-by-event-tab");
});
salesFilter.addEventListener("reset", () => {
    appliedThreshold = "";
    loadSelectedReport("sales-by-event-tab");
});

loadSelectedReport("inventory-tab");
