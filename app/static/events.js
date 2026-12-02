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

    // Display available tickets with purchase controls (6)
    results.append(element("h2", "Tickets"));

    if (event.ticket_types.length) {
        for (const ticket of event.ticket_types) {
            const section = element("div");
            section.className = "ticket-option";

            const name = element("h3", ticket.name);
            const price = element("p", `Price: ${dollars.format(ticket.price)}`);
            const available = element("p", `Available: ${ticket.quantity_remaining}`);

            const quantityLabel = element("label", "Quantity: ");
            const quantity = element("input");

            quantity.type = "number";
            quantity.min = "1";
            quantity.max = String(Math.min(10, ticket.quantity_remaining));
            quantity.value = "1";
            quantity.disabled = ticket.quantity_remaining === 0;

            const button = element("button", "Purchase tickets");
            button.type = "button";
            button.disabled = ticket.quantity_remaining === 0;

            const failButton = element("button", "Test Failed Payment (Rollback)");
            failButton.type = "button";
            failButton.disabled = ticket.quantity_remaining === 0;

            failButton.addEventListener("click", async () => {
                const count = Number(quantity.value);

                if (
                    !Number.isInteger(count) ||
                    count < 1 ||
                    count > 10 ||
                    count > ticket.quantity_remaining
                ) {
                    message.textContent = "Please enter a valid ticket quantity.";
                    message.className = "purchase-status error";
                    return;
                }

                button.disabled = true;
                failButton.disabled = true;

                try {
                    await purchaseTickets(ticket.id, count, message, true);
                } finally {
                    button.disabled = false;
                    failButton.disabled = false;
                }
            });

            const message = element("p");
            message.className = "purchase-status";
            message.setAttribute("aria-live", "polite");

            button.addEventListener("click", async () => {
                const count = Number(quantity.value);

                if (
                    !Number.isInteger(count) ||
                    count < 1 ||
                    count > 10 ||
                    count > ticket.quantity_remaining
                ) {
                    message.textContent = "Please enter a valid ticket quantity.";
                    message.className = "purchase-status error";
                    return;
                }

                button.disabled = true;

                try {
                    await purchaseTickets(ticket.id, count, message);
                } finally {
                    button.disabled = false;
                }
            });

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
    await loadEventReviews(event.id);
    status.hidden = true;
}

// Ticket purchase (6)
// Submit a ticket purchase to the backend.
async function purchaseTickets(ticketId, quantity, message, simulateFailure = false) {
    message.textContent = "Processing purchase...";
    message.className = "purchase-status";

    try {
        const response = await fetch("/purchases", {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
            },
            body: JSON.stringify({
                ticket_type_id: ticketId,
                quantity: quantity,
                simulate_payment_failure: simulateFailure,
            }),
        });

        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.detail || "Purchase failed.");
        }

        message.textContent =
            `Purchase successful! Order #${data.order_id}. Total: 
        ${dollars.format(Number(data.total))}`;

        message.className = "purchase-status success";

        // Reload event details to show updated ticket availability.
        results.replaceChildren();
        await viewEvent();

    } catch (error) {
        message.textContent = error.message;
        message.className = "purchase-status error";
    }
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


// Event reviews (8)
// Display reviews and allow signed-in customers to submit one.
async function loadEventReviews(eventId) {
    results.append(element("h2", "Reviews"));

    const reviewsContainer = element("div");
    results.append(reviewsContainer);

    // Check whether a customer is signed in.
    let signedIn = false;

    try {
        const accountResponse = await fetch("/auth/me", {
            cache: "no-store"
        });

        if (accountResponse.ok) {
            const user = await accountResponse.json();
            signedIn = user.role === "customer";
        }
    } catch {
        // Reviews can still be displayed if authentication lookup fails.
    }

    // Show the review form only to signed-in customers.
    if (signedIn) {
        const form = element("form");
        form.className = "review-form";

        const heading = element("h3", "Write a review");

        const ratingLabel = element("label", "Rating (1–5 stars)");
        const rating = element("select");
        rating.required = true;

        for (let i = 1; i <= 5; i++) {
            rating.add(new Option(`${i} star${i > 1 ? "s" : ""}`, i));
        }

        const commentLabel = element("label", "Your comment");
        const comment = element("textarea");
        comment.required = true;
        comment.maxLength = 1000;
        comment.rows = 4;

        const button = element("button", "Submit Review");
        button.type = "submit";

        const feedback = element("p");
        feedback.setAttribute("aria-live", "polite");

        form.append(
            heading,
            ratingLabel,
            rating,
            commentLabel,
            comment,
            button,
            feedback
        );

        form.addEventListener("submit", async (event) => {
            event.preventDefault();

            const text = comment.value.trim();

            if (!text) {
                feedback.textContent = "Please enter a comment.";
                return;
            }

            button.disabled = true;
            feedback.textContent = "Submitting review...";

            try {
                const response = await fetch(
                    `/events/${eventId}/reviews`,
                    {
                        method: "POST",
                        credentials: "same-origin",
                        headers: {
                            "Content-Type": "application/json",
                        },
                        body: JSON.stringify({
                            rating: Number(rating.value),
                            comment: text,
                        }),
                    }
                );

                const responseText = await response.text();

                console.log("Review POST status:", response.status);
                console.log("Review POST response:", responseText);

                let data = {};

                try {
                    data = JSON.parse(responseText);
                } catch {
                    throw new Error(
                        `Backend returned non-JSON response (${response.status}): ${responseText}`
                    );
                }

                if (!response.ok) {
                    throw new Error(data.detail || "Could not submit review.");
                }

                feedback.textContent = "Review submitted successfully!";
                comment.value = "";

                // Refresh the displayed reviews.
                await displayReviews(eventId, reviewsContainer);

            } catch (error) {
                feedback.textContent = error.message;
            } finally {
                button.disabled = false;
            }
        });

        results.append(form);
    } else {
        results.append(
            element("p", "Sign in as a customer to submit a review.")
        );
    }

    await displayReviews(eventId, reviewsContainer);
}


// Retrieve and display reviews from PostgreSQL.
async function displayReviews(eventId, container) {
    try {
        const response = await fetch(`/events/${eventId}/reviews`);

        if (!response.ok) {
            throw new Error("Could not load reviews.");
        }

        const reviews = await response.json();
        container.replaceChildren();

        if (!reviews.length) {
            container.append(element("p", "No reviews yet."));
            return;
        }

        for (const review of reviews) {
            const section = element("div");
            section.className = "review-item";

            section.append(
                element("h3", review.customer_name),
                element("p", `${"★".repeat(review.rating)}${"☆".repeat(5 - review.rating)} (${review.rating}/5)`),
                element("p", review.comment),
                element(
                    "small",
                    new Date(review.created_at).toLocaleDateString()
                )
            );

            container.append(section);
        }
    } catch (error) {
        container.append(element("p", error.message));
    }
}


loadPage();
