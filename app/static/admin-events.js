import {eventListQuery, requestManagedEvent, withEventListQuery} from "./admin-event-api.js";

const listQuery = eventListQuery();
const searchInput = document.querySelector("#event-name");
const eventResults = document.querySelector("#event-results");
const eventRows = document.querySelector("#event-rows");
const listStatus = document.querySelector("#event-results-status");
const pagination = document.querySelector("#event-pagination");
const previousEvents = document.querySelector("#previous-events");
const nextEvents = document.querySelector("#next-events");
const firstEvents = document.querySelector("#first-events");
const newEventLink = document.querySelector("#new-event-link");
const clearSearch = document.querySelector("#clear-event-search");
const pacificDate = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles", dateStyle: "medium", timeStyle: "short",
});

searchInput.value = listQuery.get("q") || "";
clearSearch.hidden = !searchInput.value && !listQuery.has("before") && !listQuery.has("after");
newEventLink.href = withEventListQuery("/admin/manage-events/new", listQuery);

// Give each result a direct editor link and show its context at narrow widths.
function appendEventRow(event) {
    const row = eventRows.insertRow();
    const name = row.insertCell();
    const title = document.createElement("strong");
    title.textContent = event.title;
    const start = pacificDate.format(new Date(event.starts_at));
    const venue = `${event.venue.name}, ${event.venue.city}`;
    const mobile = document.createElement("span");
    mobile.className = "event-list-mobile";
    mobile.textContent = `${start} Pacific · ${venue}`;
    name.append(title, mobile);

    for (const value of [start, venue]) {
        const cell = row.insertCell();
        cell.className = "event-list-desktop";
        cell.textContent = value;
    }
    const edit = document.createElement("a");
    edit.href = withEventListQuery(`/admin/manage-events/${event.id}`, listQuery);
    edit.textContent = "Edit";
    edit.setAttribute("aria-label", `Edit ${event.title}, ${start} Pacific, ${venue}`);
    row.insertCell().append(edit);
}

// Build a neighbor link for the current search without fetching other pages.
function setEventPageLink(link, direction, cursor) {
    link.hidden = cursor === null;
    if (cursor === null) return;
    const query = new URLSearchParams();
    if (listQuery.has("q")) query.set("q", listQuery.get("q"));
    query.set(direction, cursor);
    link.href = withEventListQuery("/admin", query);
}

// Fetch just the current results and expose paging where it is available.
async function loadManagedEvents() {
    eventResults.hidden = true;
    pagination.hidden = true;
    listStatus.textContent = "Loading events…";
    try {
        const page = await requestManagedEvent(withEventListQuery("/admin/events", listQuery));
        eventRows.replaceChildren();
        for (const event of page.events) appendEventRow(event);
        eventResults.hidden = page.events.length === 0;
        listStatus.textContent = page.events.length
            ? `Showing ${page.events.length} ${page.events.length === 1 ? "event" : "events"}.`
            : listQuery.has("q") ? "No events match this search." : "No events on this page.";
        setEventPageLink(previousEvents, "before", page.previous_before);
        setEventPageLink(nextEvents, "after", page.next_after);
        const restart = new URLSearchParams(listQuery);
        restart.delete("after");
        restart.delete("before");
        firstEvents.href = withEventListQuery("/admin", restart);
        firstEvents.hidden = page.events.length > 0 || restart.toString() === listQuery.toString();
        pagination.hidden = previousEvents.hidden && nextEvents.hidden && firstEvents.hidden;
    } catch (error) {
        listStatus.textContent = error.message;
    }
}

loadManagedEvents();
// Refresh any renamed events when the browser restores a cached list page.
window.addEventListener("pageshow", (event) => {
    if (event.persisted) loadManagedEvents();
});
