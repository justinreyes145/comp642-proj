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

// Tag (22)

// Search for events using a MongoDB tag.
async function searchByTag(tag) {
    tag = tag.trim();

    if (!tag) {
        status.textContent = "Please enter a tag.";
        return;
    }

    results.replaceChildren();
    status.hidden = false;
    status.textContent = "Searching events...";

    try {
        const url = `/events/by-tag?${new URLSearchParams({ tag })}`;
        const events = await getJson(url);

        if (events.length === 0) {
            status.textContent = `No events found with tag "${tag}".`;
            return;
        }

        status.textContent = `${events.length} events found with tag "${tag}".`;
        showEventTable(events);

    } catch (error) {
        status.textContent = error.message;
    }
}

// Tags (22)

// Load available tags from the API and populate the tag dropdown.
async function loadTagOptions() {
    const tags = await getJson("/tags");
    const select = document.querySelector("#tag-filter");

    select.replaceChildren(new Option("All tags", ""));

    for (const tag of tags) {
        select.add(new Option(tag, tag));
    }
}

// Speaker search (23)

async function loadSpeakerOptions() {
    const speakers = await getJson("/speakers");
    const select = document.querySelector("#speaker-filter");

    select.replaceChildren(new Option("All speakers", ""));

    for (const speaker of speakers) {
        select.add(new Option(speaker, speaker));
    }
}

// Filter genre (25)
async function loadGenreOptions() {
    const genres = await getJson("/genres");
    const select = document.querySelector("#genre-filter");

    select.replaceChildren(new Option("All genres", ""));

    for (const genre of genres) {
        select.add(new Option(genre, genre));
    }
}


// Load venue and tag options and render matching events.

async function browseEvents() {
    const eventUrl = selectedVenue
        ? `/events?${new URLSearchParams({ venue_id: selectedVenue })}`
        : "/events";

    // Load initial data and dropdown options.
    const [venues, events] = await Promise.all([
        getJson("/venues"),
        getJson(eventUrl),
        loadTagOptions(),
        loadSpeakerOptions(),
    ]);

    await loadGenreOptions();


    // Populate venue dropdown.
    const venueSelect = document.querySelector("#venue");
    venueSelect.replaceChildren(new Option("All venues", ""));

    for (const venue of venues) {
        venueSelect.add(new Option(venue.name, venue.id));
    }

    venueSelect.value = selectedVenue;

    // Show filters.
    document.querySelector("#filters").hidden = false;

    const tagSelect = document.querySelector("#tag-filter");
    const speakerSelect = document.querySelector("#speaker-filter");
    const filterForm = document.querySelector("#event-filters");
    const ratingSelect = document.querySelector("#rating-filter");
    const ageInput = document.querySelector("#age-filter");
    const genreSelect = document.querySelector("#genre-filter");

    // Apply selected filters.
    filterForm.addEventListener("submit", async (e) => {
        e.preventDefault();

        const venueId = venueSelect.value;
        const tag = tagSelect.value;
        const speaker = speakerSelect.value;
        const rating = ratingSelect.value;
        const genre = genreSelect.value;
        const age = ageInput.value;

        results.replaceChildren();
        status.hidden = false;
        status.textContent = "Searching events...";

        try {
            let matchingEvents = null;

            // Search by tag.
            if (tag) {
                const url = `/events/by-tag?${new URLSearchParams({ tag })}`;
                matchingEvents = await getJson(url);
            }

            // Search by speaker.
            if (speaker) {
                const url = `/events/by-speaker?${new URLSearchParams({ speaker })}`;
                const speakerEvents = await getJson(url);

                if (matchingEvents === null) {
                    matchingEvents = speakerEvents;
                } else {
                    matchingEvents = matchingEvents.filter(event =>
                        speakerEvents.some(match => match.id === event.id)
                    );
                }
            }


            // Search by concert genre.
            if (genre) {
                const url = `/events/by-genre?${new URLSearchParams({ genre })}`;
                const genreEvents = await getJson(url);

                if (matchingEvents === null) {
                    matchingEvents = genreEvents;
                } else {
                    matchingEvents = matchingEvents.filter(event =>
                        genreEvents.some(match => match.id === event.id)
                    );
                }
            }

            
            // Search by visitor age.
            if (age !== "") {
                const url = `/events/age-appropriate?${new URLSearchParams({ age })}`;
                const ageEvents = await getJson(url);

                if (matchingEvents === null) {
                    matchingEvents = ageEvents;
                } else {
                    matchingEvents = matchingEvents.filter(event =>
                        ageEvents.some(match => match.id === event.id)
                    );
                }
            }


            // Search by minimum review rating.
            if (rating) {
                const url = `/events/highly-rated?${new URLSearchParams({ rating })}`;
                const ratedEvents = await getJson(url);

                if (matchingEvents === null) {
                    matchingEvents = ratedEvents;
                } else {
                    matchingEvents = matchingEvents.filter(event =>
                        ratedEvents.some(match => match.id === event.id)
                    );
                }
            }

            // If neither tag nor speaker is selected, load events normally.
            if (matchingEvents === null) {
                const url = venueId
                    ? `/events?${new URLSearchParams({ venue_id: venueId })}`
                    : "/events";

                matchingEvents = await getJson(url);
            }

            // Apply venue filter.
            if (venueId) {
                matchingEvents = matchingEvents.filter(
                    event => String(event.venue.id) === venueId
                );
            }

            if (matchingEvents.length === 0) {
                status.textContent = "No matching events found.";
                return;
            }

            status.textContent =
                `${matchingEvents.length} matching events found.`;

            showEventTable(matchingEvents);

        } catch (error) {
            status.textContent = error.message;
        }
    });

    // Display all events initially.
    status.textContent = events.length === 1
        ? "1 event"
        : `${events.length} events`;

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

    // Display available tickets with purchase controls (6)
    results.append(element("h2", "Tickets"));

    if (event.ticket_types.length) {
        for (const ticket of event.ticket_types) {
            const section = element("div");
            section.className = "ticket-option";

            const name = element("h3", ticket.name);
            const price = element("p", `Price: ${dollars.format(ticket.price)}`);
            let remaining = ticket.quantity_remaining;
            const available = element("p", `Available: ${remaining}`);

            const quantityLabel = element("label", "Quantity: ");
            const quantity = element("input");

            quantity.type = "number";
            quantity.min = "1";
            quantity.max = String(Math.min(10, remaining));
            quantity.value = remaining > 0 ? "1" : "";

            const button = element("button", "Purchase tickets");
            button.type = "button";

            const failButton = element("button", "Test Failed Payment (Rollback)");
            failButton.type = "button";

            const message = element("p");
            message.className = "purchase-status";
            message.setAttribute("aria-live", "polite");

            const controls = [quantity, button, failButton];
            for (const control of controls) control.disabled = remaining === 0;

            // Update this ticket's inventory and keep its receipt visible after checkout.
            async function submitPurchase(simulateFailure) {
                const count = Number(quantity.value);

                if (!Number.isInteger(count) || count < 1 || count > Math.min(10, remaining)) {
                    message.textContent = "Please enter a valid ticket quantity.";
                    message.className = "purchase-status error";
                    return;
                }

                for (const control of controls) control.disabled = true;
                message.textContent = "Processing purchase...";
                message.className = "purchase-status";

                try {
                    const receipt = await purchaseTickets(ticket.id, count, simulateFailure);
                    remaining = receipt.quantity_remaining;
                    const maxQuantity = Math.min(10, remaining);
                    available.textContent = `Available: ${remaining}`;
                    quantity.max = String(maxQuantity);
                    quantity.value = remaining > 0 ? String(Math.min(count, maxQuantity)) : "";
                    message.textContent =
                        `Purchase successful! Order #${receipt.order_id}. Total: ${dollars.format(receipt.total)}`;
                    message.className = "purchase-status success";
                } catch (error) {
                    message.textContent = error.message;
                    message.className = "purchase-status error";
                } finally {
                    for (const control of controls) control.disabled = remaining === 0;
                }
            }

            button.addEventListener("click", () => submitPurchase(false));
            failButton.addEventListener("click", () => submitPurchase(true));

            quantityLabel.append(quantity);

            section.append(
                name,
                price,
                available,
                quantityLabel,
                button,
                failButton,
                message
            );

            results.append(section);
        }
    } else {
        results.append(element("p", "No ticket types are listed."));
    }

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

    // Display existing reviews (8)
    addSection("Reviews", ["Rating", "Comment"], (content.reviews || []).map((review) => [
        `${review.rating}/5`,
        review.comment,
    ]), "No reviews yet.");

    // Review submission form.
    results.append(element("h2", "Leave a Review"));

    const form = element("form");
    form.className = "review-form";

    const ratingLabel = element("label", "Rating: ");
    const rating = element("select");
    rating.required = true;

    for (let i = 5; i >= 1; i--) {
        rating.add(new Option(`${i}/5`, i));
    }

    ratingLabel.append(rating);

    const commentLabel = element("label", "Comment: ");
    const comment = element("textarea");
    comment.required = true;
    comment.maxLength = 1000;
    comment.placeholder = "Share your experience...";
    commentLabel.append(comment);

    const submit = element("button", "Submit Review");
    submit.type = "submit";

    const message = element("p");
    message.setAttribute("aria-live", "polite");

    form.append(ratingLabel, commentLabel, submit, message);

    form.addEventListener("submit", async (e) => {
        e.preventDefault();

        submit.disabled = true;
        message.textContent = "Submitting review...";

        try {
            await submitReview(
                eventId,
                Number(rating.value),
                comment.value.trim()
            );

            message.textContent = "Review submitted successfully!";

            // Reload event details to show the newly saved review.
            results.replaceChildren();
            await viewEvent();

        } catch (error) {
            message.textContent = error.message;
            submit.disabled = false;
        }
    });

    results.append(form);

    status.hidden = true;
}

// Submit a ticket purchase and return its committed receipt.
async function purchaseTickets(ticketId, quantity, simulateFailure) {
    const response = await fetch("/purchases", {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
        },
        body: JSON.stringify({
            ticket_type_id: ticketId,
            quantity,
            simulate_payment_failure: simulateFailure,
        }),
    });

    if (!response.ok) {
        const error = await response.json().catch(() => null);
        throw new Error(typeof error?.detail === "string" ? error.detail : "Purchase failed.");
    }
    return response.json();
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

// Reviews (8)
// Submit a review for an event.
async function submitReview(eventId, rating, comment) {
    const response = await fetch(
        `/events/${encodeURIComponent(eventId)}/reviews`,
        {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
            },
            body: JSON.stringify({
                rating,
                comment,
            }),
        }
    );

    if (!response.ok) {
        const error = await response.json().catch(() => null);

        throw new Error(
            typeof error?.detail === "string"
                ? error.detail
                : "Could not submit review."
        );
    }

    return response.json();
}


loadPage();
