const params = new URLSearchParams(window.location.search);
const selectedVenue = params.get("venue") || "";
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
async function getJson(url) {
    const response = await fetch(url);
    if (!response.ok) {
        if (response.status === 404) throw new Error("This event could not be found.");
        throw new Error("Event data could not be loaded. Try refreshing the page.");
    }
    return response.json();
}

// Add a labeled results table with column headers.
function addTable(label, headers, rows) {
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
    results.append(wrapper);
}

// Keep the venue filter or trending view when opening an event.
function eventLink(event) {
    const query = new URLSearchParams({ event: event.id });
    if (selectedVenue) query.set("venue", selectedVenue);
    if (showTrending) query.set("view", "trending");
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

// Load venue options and render the events that match the selected venue.
async function browseEvents() {
    const eventUrl = selectedVenue ? `/events?${new URLSearchParams({ venue_id: selectedVenue })}` : "/events";
    const [venues, events] = await Promise.all([getJson("/venues"), getJson(eventUrl)]);
    const select = document.querySelector("#venue");
    for (const venue of venues) select.add(new Option(venue.name, venue.id));
    select.value = selectedVenue;
    document.querySelector("#filters").hidden = false;
    status.textContent = events.length === 1 ? "1 event" : `${events.length} events`;
    if (events.length === 0) {
        status.textContent = "No events at this venue.";
        return;
    }
    showEventTable(events);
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

// Show a detail section with a table or an empty-state message.
function addSection(heading, headers, rows, emptyMessage) {
    results.append(element("h2", heading));
    if (rows.length) {
        addTable(heading, headers, rows);
    } else {
        results.append(element("p", emptyMessage));
    }
}

// Show ticket availability and the content available for this event type.
async function viewEvent() {
    title.textContent = "Event details";
    const back = document.querySelector("#back-link");
    if (showTrending) {
        back.href = "/?view=trending";
        back.textContent = "Back to trending";
    } else if (selectedVenue) {
        back.href = `/?${new URLSearchParams({ venue: selectedVenue })}`;
    }
    back.hidden = false;

    const event = await getJson(`/events/${encodeURIComponent(eventId)}`);
    title.textContent = event.title;
    document.title = `${event.title} | Event Ticketing`;
    const meta = element("p", `${dateTime.format(new Date(event.starts_at))} Pacific · ${event.venue.name}, ${event.venue.city}`);
    meta.className = "event-meta";
    results.append(meta);
    const content = event.content;
    if (content.description) results.append(element("p", content.description));
    if (content.tags?.length) results.append(element("p", `Tags: ${content.tags.join(", ")}`));

    addSection("Tickets", ["Ticket type", "Price", "Available"],
        event.ticket_types.map((ticket) => [ticket.name, dollars.format(ticket.price), ticket.quantity_remaining]),
        "No ticket types are listed.");

    if (content.speakers?.length) {
        addSection("Speakers", ["Name", "Organization", "Topics"], content.speakers.map((speaker) => [
            speaker.name, speaker.organization, (speaker.topics || []).join(", "),
        ]));
    }
    if (content.schedule?.length) {
        addSection("Schedule", ["Time", "Session", "Room"], content.schedule.map((session) => [
            session.time, session.session, session.room,
        ]));
    }
    if (content.performers?.length || content.genres?.length || Number.isInteger(content.ageRestriction)) {
        results.append(element("h2", "Concert details"));
        if (content.performers?.length) results.append(element("p", `Performers: ${content.performers.join(", ")}`));
        if (content.genres?.length) results.append(element("p", `Genres: ${content.genres.join(", ")}`));
        if (Number.isInteger(content.ageRestriction)) {
            results.append(element("p", content.ageRestriction ? `Ages ${content.ageRestriction} and up` : "All ages"));
        }
    }
    addSection("Reviews", ["Rating", "Comment"], (content.reviews || []).map((review) => [
        `${review.rating}/5`, review.comment,
    ]), "No reviews yet.");
    status.hidden = true;
}

// Choose the page from the URL and display any loading error.
async function loadPage() {
    document.querySelector(showTrending ? "#trending-nav" : "#browse-nav").setAttribute("aria-current", "page");
    try {
        if (eventId) await viewEvent();
        else if (showTrending) await browseTrending();
        else await browseEvents();
    } catch (error) {
        status.textContent = error instanceof TypeError ? "Event data could not be loaded. Try refreshing the page." : error.message;
    }
}

loadPage();
