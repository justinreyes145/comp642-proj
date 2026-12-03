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

// Render event summaries with an extra view-count column for trending.
function showEventTable(events) {
    const headers = ["Event", "Type", "Date and time (Pacific)", "Venue"];
    if (showTrending) headers.push("Views");
    const rows = events.map((event) => {
        const category = element("span", event.category);
        category.className = "event-category";
        const row = [eventLink(event), category, dateTime.format(new Date(event.starts_at)), event.venue.name];
        if (showTrending) row.push(event.views);
        return row;
    });
    addTable(showTrending ? "Trending events" : "Events", headers, rows);
}

const filterForm = document.querySelector("#event-filters");
const filterOptionsStatus = document.querySelector("#filter-options-status");
const clearFilters = document.querySelector("#clear-filters");
const moreFilters = document.querySelector("#more-filters");
const filterKeys = [
    "venue_id", "tag", "genre", "tag_or_genre", "speaker", "speaker_organization", "speaker_topic", "rating", "age",
];
let browseRequest;

// Return the applied filters, including the older venue parameter on bookmarked links.
function appliedFilters() {
    const location = new URLSearchParams(window.location.search);
    const query = new URLSearchParams();
    for (const key of filterKeys) {
        const value = location.get(key) || (key === "venue_id" ? location.get("venue") : "");
        if (value) query.set(key, value);
    }
    return query;
}

// Preserve selected values while asynchronous options load or are unavailable.
function setFilterValue(field, value) {
    if (field.type === "checkbox") {
        field.checked = value === "true";
        return;
    }
    if (field.tagName === "SELECT" && value && ![...field.options].some(option => option.value === value)) {
        const restored = new Option(value, value);
        restored.dataset.restored = "true";
        field.add(restored);
    }
    field.value = value;
}

// Restore the form and clear action from the current URL.
function restoreFilters(query) {
    for (const key of filterKeys) {
        const field = filterForm.elements[key];
        if (field.tagName === "SELECT") {
            for (const option of [...field.options]) {
                if (option.dataset.restored && option.value !== query.get(key)) option.remove();
            }
        }
        setFilterValue(field, query.get(key) || "");
    }
    if ([...query.keys()].some(key => key !== "venue_id")) moreFilters.open = true;
    clearFilters.hidden = query.size === 0;
}

// Load one dropdown independently of the event list and the other dropdowns.
async function loadFilterOptions(name, url, label, failed) {
    const select = filterForm.elements[name];
    try {
        const options = await getJson(url);
        const selected = select.value;
        select.replaceChildren(select.options[0], ...options.map(option =>
            typeof option === "string" ? new Option(option, option) : new Option(option.name, option.id)
        ));
        setFilterValue(select, selected);
    } catch {
        failed.push(label);
        filterOptionsStatus.textContent = `Could not load ${failed.join(", ")}. Other filters are still available.`;
        filterOptionsStatus.hidden = false;
    }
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
        status.textContent = events.length
            ? `${events.length} ${events.length === 1 ? "event" : "events"}`
            : query.size ? "No events match these filters." : "No events are listed.";
        if (events.length) showEventTable(events);
    } catch (error) {
        if (!signal.aborted) status.textContent = error.message;
    }
}

// Use browser history for filter changes so deep links and Back restore the result set.
function browseEvents() {
    document.querySelector("#filters").hidden = false;
    const failed = [];
    loadFilterOptions("venue_id", "/venues", "venues", failed);
    loadFilterOptions("tag", "/tags", "tags", failed);
    loadFilterOptions("speaker", "/speakers", "speakers", failed);
    loadFilterOptions("genre", "/genres", "genres", failed);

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
        const path = query.size ? `/?${query}` : "/";
        if (path !== "/" + window.location.search) window.history.pushState(null, "", path);
        loadFromUrl();
    });
    window.addEventListener("popstate", loadFromUrl);
    loadFromUrl();
}

// Render the event ranking returned by the API.
async function browseTrending() {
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

// Render a ticket's stock and quote, with actions for customers only.
function ticketOption(ticket, canBuy) {
    const section = element("div");
    section.className = "ticket-option";
    const price = element("p");
    const available = element("p");
    let quotedPrice = ticket.price;
    let remaining = ticket.quantity_remaining;
    section.append(element("h3", ticket.name), price, available);
    price.textContent = `Price: ${dollars.format(quotedPrice)}`;
    available.textContent = `Available: ${remaining}`;
    if (!canBuy) return section;

    const quantityLabel = element("label", "Quantity: ");
    const quantity = element("input");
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
    const message = element("p");
    message.setAttribute("role", "status");
    section.append(quantityLabel, purchase, demo, message);
    const controls = [quantity, purchase, fail];

    // Update the next quote and allowed quantities after a save or a conflict.
    function updateQuote() {
        const max = Math.min(10, remaining);
        price.textContent = `Price: ${dollars.format(quotedPrice)}`;
        available.textContent = `Available: ${remaining}`;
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
    return section;
}

// Fetch the projected schedule on demand without refreshing event details.
function addSchedule(event) {
    const heading = element("h2", "Schedule");
    const button = element("button", "Show schedule");
    button.type = "button";
    const message = element("p");
    message.setAttribute("role", "status");
    const schedule = element("div");
    results.append(heading, button, message, schedule);
    button.addEventListener("click", async () => {
        button.disabled = true;
        message.textContent = "Loading schedule…";
        try {
            const entries = await getJson(`/events/${event.id}/schedule`);
            if (entries.length) {
                addTable("Event schedule", ["Time", "Session", "Room"],
                    entries.map(entry => [entry.time, entry.session, entry.room]), schedule);
            }
            button.hidden = true;
            message.textContent = entries.length ? "" : "No schedule has been added.";
        } catch (error) {
            message.textContent = error.message;
            button.disabled = false;
        }
    });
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
    const ratingLabel = element("label", "Rating: ");
    const rating = element("select");
    for (let value = 5; value >= 1; value--) rating.add(new Option(`${value}/5`, value));
    ratingLabel.append(rating);
    const commentLabel = element("label", "Comment: ");
    const comment = element("textarea");
    comment.required = true;
    comment.maxLength = 1000;
    commentLabel.append(comment);
    const submit = element("button", "Submit review");
    submit.type = "submit";
    const message = element("p");
    message.setAttribute("role", "status");
    form.append(ratingLabel, commentLabel, submit, message);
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

// Show event information and display controls based on the active account.
async function viewEvent() {
    title.textContent = "Event details";
    const back = document.querySelector("#back-link");
    const returnFilters = appliedFilters();
    back.href = showTrending ? "/?view=trending" : returnFilters.size ? `/?${returnFilters}` : "/";
    if (showTrending) back.textContent = "Back to trending";
    back.hidden = false;

    const [event, account] = await Promise.all([getJson(`/events/${encodeURIComponent(eventId)}`), accountSession]);
    const isCustomer = account?.role === "customer";
    title.textContent = event.title;
    document.title = `${event.title} | Event Ticketing`;
    const meta = element("p", `${dateTime.format(new Date(event.starts_at))} Pacific · ${event.venue.name}, ${event.venue.city}`);
    meta.className = "event-meta";
    const content = event.content;
    results.append(meta);
    if (content.description) results.append(element("p", content.description));
    if (content.tags?.length) results.append(element("p", `Tags: ${content.tags.join(", ")}`));

    results.append(element("h2", "Tickets"));
    const tickets = event.ticket_types;
    for (const ticket of tickets) results.append(ticketOption(ticket, isCustomer));
    if (!tickets.length) results.append(element("p", "No ticket types are listed."));
    if (!account) {
        const action = tickets.some(ticket => ticket.quantity_remaining > 0)
            ? "Sign in to buy tickets or leave a review" : "Sign in to leave a review";
        const prompt = element("p");
        prompt.append(eventSignInLink(action));
        results.append(prompt);
    }

    if (content.speakers?.length) {
        results.append(element("h2", "Speakers"));
        addTable("Speakers", ["Name", "Organization", "Topics"], content.speakers.map(speaker =>
            [speaker.name, speaker.organization, (speaker.topics || []).join(", ")]));
    }
    if (content.schedule?.length) addSchedule(event);
    if (content.performers?.length || content.genres?.length || Number.isInteger(content.ageRestriction)) {
        results.append(element("h2", "Concert details"));
        if (content.performers?.length) results.append(element("p", `Performers: ${content.performers.join(", ")}`));
        if (content.genres?.length) results.append(element("p", `Genres: ${content.genres.join(", ")}`));
        if (Number.isInteger(content.ageRestriction)) {
            results.append(element("p", content.ageRestriction ? `Ages ${content.ageRestriction} and up` : "All ages"));
        }
    }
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
