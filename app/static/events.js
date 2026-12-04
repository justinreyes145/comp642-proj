const params = new URLSearchParams(window.location.search);
const eventId = params.get("event");
const showTrending = params.get("view") === "trending";
const results = document.querySelector("#results");
const status = document.querySelector("#status");
const title = document.querySelector("#page-title");
const dateTime = new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium", timeStyle: "short", timeZone: "America/Los_Angeles",
});
const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

// Create a DOM element with optional plain text.
function element(tag, text) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    return node;
}

// Read an API response and turn HTTP failures into UI messages.
async function getJson(url, options) {
    const response = await fetch(url, options);
    if (!response.ok) {
        const data = await response.json().catch(() => null);
        const detail = data?.detail;
        const message = typeof detail === "string" ? detail
            : Array.isArray(detail) ? detail[0]?.msg?.replace(/^Value error, /, "") : detail?.message;
        const fallback = response.status === 404 ? "This event could not be found."
            : "Event data could not be loaded. Try again.";
        const error = new Error(message || fallback);
        error.status = response.status;
        error.detail = detail;
        throw error;
    }
    return response.json();
}

// Add a labeled results table with column headers.
function addTable(label, headers, rows, container = results) {
    const wrapper = element("div");
    wrapper.className = "table-wrap";
    const table = element("table");
    table.setAttribute("aria-label", label);
    const header = table.createTHead().insertRow();
    for (const heading of headers) {
        const cell = element("th", heading);
        cell.scope = "col";
        header.append(cell);
    }
    const body = table.createTBody();
    for (const values of rows) {
        const row = body.insertRow();
        for (const value of values) row.insertCell().append(value);
    }
    wrapper.append(table);
    container.append(wrapper);
}

// Keep the applied search or Trending view when opening an event.
function eventLink(event) {
    const query = showTrending ? new URLSearchParams({view: "trending"}) : appliedFilters();
    query.set("event", event.id);
    const link = element("a", event.title);
    link.href = `/?${query}`;
    return link;
}

// Mark visible labels so they can be refreshed when category definitions arrive.
function categoryText(category) {
    const label = element("span", categoryLabel(category));
    label.dataset.categoryLabel = category;
    return label;
}

// Render event summaries with an extra view-count column for trending.
function showEventTable(events) {
    const headers = ["Event", "Type", "Date and time (Pacific)", "Venue"];
    if (showTrending) headers.push("Views");
    const rows = events.map((event) => {
        const row = [eventLink(event), categoryText(event.category), dateTime.format(new Date(event.starts_at)), event.venue.name];
        if (showTrending) row.push(event.views);
        return row;
    });
    addTable(showTrending ? "Trending events" : "Events", headers, rows);
}

const filterForm = document.querySelector("#event-filters");
const filterOptionsStatus = document.querySelector("#filter-options-status");
const clearFilters = document.querySelector("#clear-filters");
const moreFilters = document.querySelector("#more-filters");
const categoryFilters = document.querySelector("#category-filters");
const customCategoryFilters = document.querySelector("#custom-category-filters");
const extraFilters = Object.values(eventContentFields).flatMap(field => field.filters || []);
const sharedFilterKeys = ["venue_id", "category", "tag", "rating", "age"];
const filterKeys = [...sharedFilterKeys, ...extraFilters.map(filter => filter.name)];
const failedOptions = new Map();
const requestedOptions = new Map();
let browseRequest;
let displayedCustomDefinition;
let categoryDefinitionsUnavailable = false;

// Fetch the same category definitions the admin event editor uses.
async function loadCategoryDefinitions() {
    try {
        rememberCategoryDefinitions(await getJson("/event-category-definitions"));
        for (const option of filterForm.elements.category.options) {
            if (option.value) option.textContent = categoryLabel(option.value);
        }
        for (const label of document.querySelectorAll("[data-category-label]")) {
            label.textContent = categoryLabel(label.dataset.categoryLabel);
        }
    } catch {
        categoryDefinitionsUnavailable = true;
    }
}

// Return the applied filters, including the older venue parameter on bookmarked links.
function appliedFilters() {
    const location = new URLSearchParams(window.location.search);
    const query = new URLSearchParams();
    for (const key of filterKeys) {
        const value = location.get(key) || (key === "venue_id" ? location.get("venue") : "");
        if (value) query.set(key, key === "category" ? categoryKey(value) : value);
    }
    for (const value of location.getAll("attribute")) query.append("attribute", value);
    return query;
}

// Preserve selected values while asynchronous options load or are unavailable.
function setFilterValue(field, value) {
    if (field.tagName === "SELECT" && value && ![...field.options].some(option => option.value === value)) {
        const restored = new Option(field.name === "category" ? categoryLabel(value) : value, value);
        restored.dataset.restored = "true";
        field.add(restored);
    }
    field.value = value;
}

// Restore the form and clear action from the current URL.
function restoreFilters(query) {
    const category = query.get("category");
    for (const key of filterKeys) {
        const field = filterForm.elements[key];
        const value = query.get(key) || "";
        if (field.tagName === "SELECT") {
            for (const option of [...field.options]) {
                if (option.dataset.restored && option.value !== query.get(key)) option.remove();
            }
        }
        const loaded = requestedOptions.get(key);
        if (category && loaded?.category === category && loaded.ready) {
            field.value = [...field.options].some(option => option.value === value) ? value : "";
        } else {
            setFilterValue(field, value);
        }
    }
    updateCategoryFilters();
    restoreAttributeFilters(query);
    if (["tag", "rating", "age"].some(key => query.has(key))) moreFilters.open = true;
    clearFilters.hidden = query.size === 0;
}

// Create each type-specific control once so it can be restored from a saved search.
function buildCategoryFilters() {
    for (const filter of extraFilters) {
        const label = element("label", filter.label);
        label.className = "account-field";
        const field = element(filter.options || filter.type === "boolean" ? "select" : "input");
        field.name = filter.name;
        if (field.tagName === "SELECT") {
            field.add(new Option("Any", ""));
            if (filter.type === "boolean") {
                field.add(new Option("Yes", "true"));
                field.add(new Option("No", "false"));
            }
        } else {
            field.maxLength = 100;
        }
        label.append(field);
        categoryFilters.append(label);
    }
}

// Hide and clear incompatible filters when the visitor chooses a different category.
function updateCategoryFilters(clear = false) {
    const category = filterForm.elements.category.value;
    const active = categoryFieldNames(category).flatMap(name => eventContentFields[name].filters);
    const names = new Set(active.map(filter => filter.name));
    categoryFilters.hidden = names.size === 0;
    for (const filter of extraFilters) {
        const field = filterForm.elements[filter.name];
        field.disabled = !names.has(filter.name);
        field.parentElement.hidden = field.disabled;
        if (field.disabled && clear) setFilterValue(field, "");
        if (!field.disabled && filter.options) {
            loadFilterOptions(filter.name, filter.options, filter.label.toLowerCase(), category);
        }
    }
    renderAttributeFilters(category);
    showFilterOptionStatus();
}

// Build a dropdown for each field defined on the selected custom category.
function renderAttributeFilters(category) {
    const definition = eventCategoryDefinition(category);
    if (displayedCustomDefinition === definition) return;
    displayedCustomDefinition = definition;
    customCategoryFilters.replaceChildren();
    customCategoryFilters.hidden = !definition?.fields.length;
    for (const field of definition?.fields || []) {
        const label = element("label", field.label);
        label.className = "account-field";
        const select = element("select");
        select.dataset.attributeKey = field.key;
        select.add(new Option("Any", ""));
        if (field.type === "boolean") {
            select.add(new Option("Yes", "true"));
            select.add(new Option("No", "false"));
        } else {
            loadAttributeOptions(select, field.key, category);
        }
        label.append(select);
        customCategoryFilters.append(label);
    }
}

// Fill a custom text filter with choices scoped to its category.
async function loadAttributeOptions(select, key, category) {
    try {
        const query = new URLSearchParams({category});
        const values = await getJson(`/event-attribute-options/${encodeURIComponent(key)}?${query}`);
        const chosen = select.value;
        select.replaceChildren(select.options[0], ...values.map(value => new Option(value, value)));
        setFilterValue(select, chosen);
    } catch {
        if (select.isConnected) {
            filterOptionsStatus.textContent = "Some category filter choices could not be loaded.";
            filterOptionsStatus.hidden = false;
        }
    }
}

// Restore the selected custom values from the event list's URL.
function restoreAttributeFilters(query) {
    const values = new Map();
    for (const selection of query.getAll("attribute")) {
        const split = selection.indexOf(":");
        if (split >= 0) values.set(selection.slice(0, split), selection.slice(split + 1));
    }
    for (const select of customCategoryFilters.querySelectorAll("select")) {
        setFilterValue(select, values.get(select.dataset.attributeKey) || "");
    }
}

// Show only errors for choices that are relevant to the current form.
function showFilterOptionStatus() {
    const failed = [...failedOptions]
        .filter(([name]) => !filterForm.elements[name].disabled)
        .map(([, label]) => label);
    if (categoryDefinitionsUnavailable) failed.push("category filters");
    filterOptionsStatus.hidden = failed.length === 0;
    filterOptionsStatus.textContent = failed.length
        ? `Could not load ${failed.join(", ")}. Other filters are still available.` : "";
}

// Load one dropdown independently of the event list and the other dropdowns.
async function loadFilterOptions(name, url, label, category = "") {
    const path = category ? `${url}?${new URLSearchParams({category})}` : url;
    if (requestedOptions.get(name)?.path === path) return;
    const load = {path, category, ready: false};
    requestedOptions.set(name, load);
    const select = filterForm.elements[name];
    const previousSelection = select.value;
    if (category) select.replaceChildren(select.options[0]);
    failedOptions.delete(name);
    try {
        const options = await getJson(path);
        if (requestedOptions.get(name) !== load) return;
        const selected = select.value || previousSelection;
        select.replaceChildren(select.options[0], ...options.map(option =>
            typeof option === "string"
                ? new Option(name === "category" ? categoryLabel(option) : option, option)
                : new Option(option.name, option.id)
        ));
        if (category) select.value = options.includes(selected) ? selected : "";
        else setFilterValue(select, selected);
        load.ready = true;
    } catch {
        if (requestedOptions.get(name) !== load) return;
        requestedOptions.delete(name);
        failedOptions.set(name, label);
    }
    showFilterOptionStatus();
}

// Render results from only the latest Browse request.
async function loadBrowseResults(query) {
    browseRequest?.abort();
    browseRequest = new AbortController();
    const {signal} = browseRequest;
    const path = query.size ? `/events?${query}` : "/events";
    results.replaceChildren();
    status.textContent = "Loading events…";
    try {
        const events = await getJson(path, {signal});
        if (signal.aborted) return;
        const summary = events.length
            ? `${events.length} ${events.length === 1 ? "event" : "events"}`
            : query.size ? "No events match these filters." : "No events are listed.";
        const category = query.get("category");
        status.textContent = summary;
        if (category) status.append(" · ", categoryText(category));
        if (events.length) showEventTable(events);
    } catch (error) {
        if (!signal.aborted) status.textContent = error.message;
    }
}

// Use browser history for filter changes so deep links and Back restore the result set.
function browseEvents() {
    buildCategoryFilters();
    document.querySelector("#filters").hidden = false;
    loadFilterOptions("venue_id", "/venues", "venues");
    loadFilterOptions("category", "/event-categories", "categories");
    loadFilterOptions("tag", "/tags", "tags");
    filterForm.elements.category.addEventListener("change", () => updateCategoryFilters(true));

    function loadFromUrl() {
        const query = appliedFilters();
        restoreFilters(query);
        loadBrowseResults(query);
    }

    filterForm.addEventListener("submit", (event) => {
        event.preventDefault();
        const query = new URLSearchParams();
        for (const [key, value] of new FormData(filterForm)) {
            if (value.trim()) query.set(key, value.trim());
        }
        for (const select of customCategoryFilters.querySelectorAll("select")) {
            if (select.value) query.append("attribute", `${select.dataset.attributeKey}:${select.value}`);
        }
        const path = query.size ? `/?${query}` : "/";
        if (path !== "/" + window.location.search) window.history.pushState(null, "", path);
        loadFromUrl();
    });
    window.addEventListener("popstate", loadFromUrl);
    loadFromUrl();
    loadCategoryDefinitions().then(() => {
        updateCategoryFilters();
        const applied = appliedFilters();
        if (applied.get("category") === filterForm.elements.category.value) restoreAttributeFilters(applied);
    });
}

// Render the event ranking returned by the API.
async function browseTrending() {
    loadCategoryDefinitions();
    title.textContent = "Trending events";
    const events = await getJson("/trending");
    if (events.length === 0) {
        status.textContent = "Open an event to start tracking views.";
        return;
    }
    status.textContent = "Top events by views";
    showEventTable(events);
}

// Build the guest sign-in link from the current event and its return context.
function eventSignInLink(label) {
    const next = window.location.pathname + window.location.search;
    const link = element("a", label);
    link.href = `/login?${new URLSearchParams({next})}`;
    return link;
}

// Submit a JSON write using the same API error handling as detail reads.
function postJson(path, data) {
    return getJson(path, {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify(data),
    });
}

// Present errors next to the action and restore sign-in if the session expired.
function showActionError(message, error) {
    message.textContent = error.message;
    message.className = "purchase-status error";
    if (error.status === 401) message.append(" ", eventSignInLink("Sign in"));
}

// Show ticket prices and offer checkout only to customers while sales are open.
function ticketOption(ticket, isCustomer, salesOpen) {
    const item = element("li");
    item.className = "event-ticket";
    const row = element("div");
    row.className = "event-ticket-row";
    const summary = element("div");
    summary.className = "event-ticket-summary";
    const price = element("span");
    const available = element("span");
    available.className = "event-ticket-stock";
    let quotedPrice = ticket.price;
    let remaining = ticket.quantity_remaining;
    summary.append(element("h3", ticket.name), price, available);
    row.append(summary);
    item.append(row);
    price.textContent = dollars.format(quotedPrice);
    available.textContent = `${remaining} available`;
    available.hidden = !salesOpen;
    if (!isCustomer || !salesOpen) return item;

    const quantityLabel = element("label", "Qty");
    const quantity = element("input");
    quantity.setAttribute("aria-label", `Qty for ${ticket.name}`);
    quantity.type = "number";
    quantity.min = "1";
    quantity.step = "1";
    quantity.value = "1";
    quantityLabel.append(quantity);
    const purchase = element("button", "Purchase tickets");
    purchase.type = "button";
    const fail = element("button", "Test failed payment (rollback)");
    fail.type = "button";
    const demo = element("details");
    demo.className = "demo-tools";
    demo.append(element("summary", "Demo tools"), fail);
    const actions = element("div");
    actions.className = "event-ticket-actions";
    actions.append(quantityLabel, purchase, demo);
    const message = element("p");
    message.className = "purchase-status";
    message.setAttribute("role", "status");
    row.append(actions);
    item.append(message);
    const controls = [quantity, purchase, fail];

    // Update the next quote and allowed quantities after a save or a conflict.
    function updateQuote() {
        const max = Math.min(10, remaining);
        price.textContent = dollars.format(quotedPrice);
        available.textContent = `${remaining} available`;
        quantity.max = String(max);
        quantity.value = max ? String(Math.min(Number(quantity.value) || 1, max)) : "";
        for (const control of controls) control.disabled = max === 0;
    }

    // Confirm the price shown to the customer and display the committed receipt.
    async function submitPurchase(simulateFailure) {
        const count = Number(quantity.value);
        if (!Number.isInteger(count) || count < 1 || count > Math.min(10, remaining)) {
            showActionError(message, new Error("Choose an available ticket quantity."));
            return;
        }
        for (const control of controls) control.disabled = true;
        message.className = "purchase-status";
        message.textContent = "Processing purchase…";
        try {
            const receipt = await postJson("/purchases", {
                ticket_type_id: ticket.id,
                quantity: count,
                expected_unit_price: quotedPrice,
                simulate_payment_failure: simulateFailure,
            });
            remaining = receipt.quantity_remaining;
            const order = element("a", "View order");
            order.href = `/orders#order-${receipt.order_id}`;
            message.className = "purchase-status success";
            message.replaceChildren(`Order #${receipt.order_id} confirmed. Total: ${dollars.format(receipt.total)}. `, order);
        } catch (error) {
            if (error.status === 409 && typeof error.detail?.unit_price === "string") {
                quotedPrice = error.detail.unit_price;
                remaining = error.detail.quantity_remaining;
            }
            showActionError(message, error);
        } finally {
            updateQuote();
        }
    }

    purchase.addEventListener("click", () => submitPurchase(false));
    fail.addEventListener("click", () => submitPurchase(true));
    updateQuote();
    return item;
}

// Load the projected schedule alongside the other event sections.
async function addSchedule(eventId) {
    const heading = element("h2", "Schedule");
    const message = element("p", "Loading schedule…");
    message.setAttribute("role", "status");
    const schedule = element("div");
    results.append(heading, message, schedule);
    try {
        const entries = await getJson(`/events/${eventId}/schedule`);
        if (entries.length) {
            addTable("Event schedule", ["Time", "Activity", "Location"],
                entries.map(entry => [entry.time, entry.session, entry.room]), schedule);
            message.textContent = "";
            message.hidden = true;
        } else {
            message.textContent = "No schedule has been added.";
        }
    } catch (error) {
        message.textContent = error.message;
    }
}

// Render reviews and add the returned review in place after submission.
function addReviews(event, canReview) {
    const reviewList = element("div");
    const reviews = [...(event.content.reviews || [])];
    results.append(element("h2", "Reviews"), reviewList);

    function showReviews() {
        reviewList.replaceChildren();
        if (reviews.length) {
            addTable("Reviews", ["Rating", "Comment"],
                reviews.map(review => [`${review.rating}/5`, review.comment]), reviewList);
        } else {
            reviewList.append(element("p", "No reviews yet."));
        }
    }

    showReviews();
    if (!canReview) return;
    const form = element("form");
    form.className = "review-form";
    const ratingLabel = element("label", "Rating");
    ratingLabel.className = "account-field";
    const rating = element("select");
    for (let value = 5; value >= 1; value--) rating.add(new Option(`${value}/5`, value));
    ratingLabel.append(rating);
    const commentLabel = element("label", "Comment");
    commentLabel.className = "account-field";
    const comment = element("textarea");
    comment.required = true;
    comment.maxLength = 1000;
    comment.rows = 3;
    commentLabel.append(comment);
    const submit = element("button", "Submit review");
    submit.type = "submit";
    const message = element("p");
    message.setAttribute("role", "status");
    const actions = element("div");
    actions.className = "review-actions";
    actions.append(submit, message);
    form.append(ratingLabel, commentLabel, actions);
    results.append(element("h2", "Leave a review"), form);

    form.addEventListener("submit", async (submission) => {
        submission.preventDefault();
        const text = comment.value.trim();
        if (!text) {
            showActionError(message, new Error("Enter a review comment."));
            comment.focus();
            return;
        }
        submit.disabled = true;
        comment.readOnly = true;
        rating.disabled = true;
        message.className = "purchase-status";
        message.textContent = "Submitting review…";
        try {
            const saved = await postJson(`/events/${event.id}/reviews`, {rating: Number(rating.value), comment: text});
            reviews.push(saved.review);
            showReviews();
            comment.value = "";
            message.className = "purchase-status success";
            message.textContent = "Review submitted.";
        } catch (error) {
            showActionError(message, error);
        } finally {
            submit.disabled = false;
            comment.readOnly = false;
            rating.disabled = false;
        }
    });
}

// Present available details for the event's category.
function addCategoryDetails(event) {
    const {content} = event;
    const lines = [];
    for (const name of categoryFieldNames(event.category)) {
        const field = eventContentFields[name];
        const value = content[name];
        if (field.type === "rows") {
            if (value?.length) {
                results.append(element("h2", field.label));
                addTable(field.label, ["Name", "Organization", "Topics"], value.map(row =>
                    [row.name, row.organization || "", (row.topics || []).join(", ")]));
            }
            continue;
        }
        const text = Array.isArray(value) ? value.join(", ")
            : typeof value === "boolean" ? (value ? "Yes" : "No") : value;
        if (text) lines.push(element("p", `${field.label}: ${text}`));
    }
    const definition = eventCategoryDefinition(event.category);
    const values = content.categoryData?.[definition?.storage_key] || {};
    for (const field of definition?.fields || []) {
        const value = values[field.key];
        if (value == null) continue;
        const text = typeof value === "boolean" ? (value ? "Yes" : "No") : value;
        lines.push(element("p", `${field.label}: ${text}`));
    }
    if (lines.length) results.append(element("h2", `${categoryLabel(event.category)} details`), ...lines);
}

// Show event information and display controls based on the active account.
async function viewEvent() {
    title.textContent = "Event details";
    const back = document.querySelector("#back-link");
    const returnFilters = appliedFilters();
    back.href = showTrending ? "/?view=trending" : returnFilters.size ? `/?${returnFilters}` : "/";
    if (showTrending) back.textContent = "Back to trending";
    back.hidden = false;

    const definitions = loadCategoryDefinitions();
    const [event, account] = await Promise.all([getJson(`/events/${encodeURIComponent(eventId)}`), accountSession]);
    const isCustomer = account?.role === "customer";
    const salesOpen = Date.parse(event.starts_at) > Date.now();
    title.textContent = event.title;
    document.title = `${event.title} | Event Ticketing`;
    const meta = element("p");
    meta.className = "event-meta";
    meta.append(categoryText(event.category), ` · ${dateTime.format(new Date(event.starts_at))} Pacific · ${event.venue.name}, ${event.venue.city}`);
    const content = event.content;
    results.append(meta);
    if (content.description) results.append(element("p", content.description));
    if (content.tags?.length) results.append(element("p", `Tags: ${content.tags.join(", ")}`));
    const age = content.ageRestriction;
    const ageLabel = Number.isInteger(age) ? (age ? `Ages ${age} and up` : "All ages") : "Age policy not listed";
    results.append(element("p", ageLabel));

    results.append(element("h2", "Tickets"));
    if (!salesOpen) results.append(element("p", "Ticket sales are closed for this event."));
    const tickets = event.ticket_types;
    if (tickets.length) {
        const ticketList = element("ul");
        ticketList.className = "event-ticket-list";
        for (const ticket of tickets) ticketList.append(ticketOption(ticket, isCustomer, salesOpen));
        results.append(ticketList);
    } else {
        results.append(element("p", "No ticket types are listed."));
    }
    if (!account) {
        const action = salesOpen && tickets.some(ticket => ticket.quantity_remaining > 0)
            ? "Sign in to buy tickets or leave a review" : "Sign in to leave a review";
        const prompt = element("p");
        prompt.append(eventSignInLink(action));
        results.append(prompt);
    }

    await definitions;
    addCategoryDetails(event);
    if (content.schedule?.length) addSchedule(event.id);
    addReviews(event, isCustomer);
    status.hidden = true;
}

// Choose the view from the URL and display any loading error.
async function loadPage() {
    document.querySelector(showTrending ? "#trending-nav" : "#browse-nav").setAttribute("aria-current", "page");
    try {
        if (eventId) await viewEvent();
        else if (showTrending) await browseTrending();
        else browseEvents();
    } catch (error) {
        status.textContent = error instanceof TypeError ? "Event data could not be loaded. Try refreshing the page." : error.message;
    }
}

loadPage();
