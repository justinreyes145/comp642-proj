import {eventListQuery, requestManagedEvent, withEventListQuery} from "./admin-event-api.js";
import {buildCustomContentFields, fillEventContent, readEventContent, setContentCategory} from "./admin-event-content.js?v=2";

const listQuery = eventListQuery();
const eventKey = window.location.pathname.split("/").filter(Boolean).at(-1);
const isNew = eventKey === "new";
const eventEndpoint = "/admin/events/" + encodeURIComponent(eventKey);
const ticketEndpoint = eventEndpoint + "/ticket-types";
const editor = document.querySelector("#event-editor");
const editorTitle = document.querySelector("#event-editor-title");
const editorStatus = document.querySelector("#event-editor-status");
const sectionNav = document.querySelector("#event-editor-sections");
const sectionButtons = [...sectionNav.querySelectorAll("button")];
const detailsForm = document.querySelector("#event-details-form");
const categorySelect = detailsForm.elements.category;
const startField = detailsForm.elements.starts_at;
const startLockNote = document.querySelector("#event-start-lock");
const contentForm = document.querySelector("#event-content-form");
const detailsStatus = document.querySelector("#event-details-status");
const contentStatus = document.querySelector("#event-content-status");
const createStatus = document.querySelector("#event-create-status");
const saveDetails = document.querySelector("#save-event-details");
const saveContent = document.querySelector("#save-event-content");
const createEvent = document.querySelector("#create-managed-event");
const publicLink = document.querySelector("#managed-event-link");
const ticketStatus = document.querySelector("#event-tickets-status");
const ticketTable = document.querySelector("#event-tickets-table");
const ticketRows = document.querySelector("#event-ticket-rows");
const addTicket = document.querySelector("#add-ticket-type");
const ticketForm = document.querySelector("#ticket-type-form");
const ticketFormTitle = document.querySelector("#ticket-type-form-title");
const ticketFormStatus = document.querySelector("#ticket-type-form-status");
const ticketCapacityHint = document.querySelector("#ticket-capacity-hint");
const saveTicket = document.querySelector("#save-ticket-type");
const cancelTicket = document.querySelector("#cancel-ticket-type");
const pacificTime = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});
const dollars = new Intl.NumberFormat("en-US", {style: "currency", currency: "USD"});
let savedStart = null;
let loadingTickets = false;
let ticketTypes = [];
let editingTicketId = null;

document.querySelector("#back-to-admin-events").href = withEventListQuery("/admin", listQuery);

// Show status next to the action that produced it.
function showStatus(element, message) {
    element.textContent = message;
    element.hidden = !message;
}

// Keep a saved category selectable, including older custom categories.
function selectSavedCategory(category) {
    let option = [...categorySelect.options].find(choice =>
        categoryKey(choice.value) === categoryKey(category));
    if (!option) {
        option = new Option();
        categorySelect.add(option);
    }
    option.value = category;
    option.textContent = categoryLabel(category);
    option.selected = true;
}

// Keep the saved start visible and selectable after its editing window closes.
function updateStartLock() {
    const locked = savedStart !== null && Date.parse(savedStart.instant) <= Date.now();
    startField.readOnly = locked;
    startLockNote.hidden = !locked;
    if (locked) startField.value = savedStart.input;
}

// Convert stored times to Pacific wall time and retain the exact original instant.
function fillEventDetails(event) {
    const parts = Object.fromEntries(pacificTime.formatToParts(new Date(event.starts_at))
        .map(({type, value}) => [type, value]));
    const time = `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}`;
    detailsForm.elements.title.value = event.title;
    selectSavedCategory(event.category);
    setContentCategory(event.category);
    detailsForm.elements.venue_id.value = event.venue.id;
    startField.value = time;
    savedStart = {instant: event.starts_at, input: startField.value};
    updateStartLock();
    editorTitle.textContent = event.title;
    document.title = `${event.title} | Event Ticketing Admin`;
}

// Show a section without replacing drafts entered in the other sections.
function showEditorSection(selected) {
    for (const button of sectionButtons) {
        const active = button === selected;
        button.setAttribute("aria-pressed", String(active));
        document.getElementById(button.getAttribute("aria-controls")).hidden = !active;
    }
    if (selected.dataset.section === "tickets") loadTicketTypes();
}

// Show the event's current ticket rows and provide one edit action per type.
function renderTicketTypes() {
    ticketRows.replaceChildren();
    for (const ticket of ticketTypes) {
        const row = ticketRows.insertRow();
        for (const value of [ticket.name, dollars.format(ticket.price), ticket.capacity, ticket.quantity_remaining]) {
            row.insertCell().textContent = value;
        }
        const edit = document.createElement("button");
        edit.type = "button";
        edit.className = "button-secondary";
        edit.textContent = "Edit";
        edit.dataset.ticketId = ticket.id;
        edit.setAttribute("aria-label", `Edit ticket type ${ticket.name}`);
        edit.addEventListener("click", () => openTicketForm(ticket));
        row.insertCell().append(edit);
    }
    ticketTable.hidden = ticketTypes.length === 0;
}

// Read current inventory when Ticket types is opened, preserving any open draft.
async function loadTicketTypes() {
    if (loadingTickets || !ticketForm.hidden) return;
    loadingTickets = true;
    addTicket.disabled = true;
    ticketTable.hidden = true;
    showStatus(ticketStatus, "Loading ticket types…");
    try {
        ticketTypes = await requestManagedEvent(ticketEndpoint);
        renderTicketTypes();
        addTicket.disabled = false;
        showStatus(ticketStatus, ticketTypes.length ? "" : "No ticket types have been added.");
    } catch (error) {
        showStatus(ticketStatus, error.message);
    } finally {
        loadingTickets = false;
    }
}

// Fill a single add/edit form and show the recorded number already sold.
function openTicketForm(ticket = null) {
    editingTicketId = ticket?.id ?? null;
    ticketFormTitle.textContent = ticket ? "Edit ticket type" : "Add ticket type";
    ticketForm.elements.name.value = ticket?.name ?? "";
    ticketForm.elements.price.value = ticket?.price ?? "";
    ticketForm.elements.capacity.value = ticket?.capacity ?? "";
    const sold = ticket ? ticket.capacity - ticket.quantity_remaining : 0;
    showStatus(ticketCapacityHint, ticket ? `Already sold: ${sold}. Capacity must be at least ${sold}.` : "");
    showStatus(ticketFormStatus, "");
    ticketForm.hidden = false;
    addTicket.disabled = true;
    for (const button of ticketRows.querySelectorAll("button")) button.disabled = true;
    ticketForm.elements.name.focus();
}

// Close the form and return focus to the edited ticket or the Add button.
function closeTicketForm(ticketId) {
    ticketForm.hidden = true;
    editingTicketId = null;
    addTicket.disabled = false;
    for (const button of ticketRows.querySelectorAll("button")) button.disabled = false;
    const target = ticketRows.querySelector(`button[data-ticket-id="${ticketId}"]`) || addTicket;
    target.focus();
}

// Update the table with the stock returned by the committed write.
async function submitTicketType(event) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(ticketForm));
    data.capacity = Number(data.capacity);
    const ticketId = editingTicketId;
    setSaveBusy(ticketForm, saveTicket, true);
    cancelTicket.disabled = true;
    showStatus(ticketFormStatus, "Saving ticket type…");
    try {
        const saved = ticketId === null
            ? await requestManagedEvent(ticketEndpoint, "POST", data)
            : await requestManagedEvent(`${ticketEndpoint}/${ticketId}`, "PUT", data);
        ticketTypes = ticketTypes.filter(ticket => ticket.id !== saved.id);
        ticketTypes.push(saved);
        ticketTypes.sort((a, b) => Number(a.price) - Number(b.price) || a.id - b.id);
        renderTicketTypes();
        closeTicketForm(saved.id);
        showStatus(ticketStatus, ticketId === null ? "Ticket type added." : "Ticket type saved.");
    } catch (error) {
        showStatus(ticketFormStatus, error.message);
    } finally {
        setSaveBusy(ticketForm, saveTicket, false);
        cancelTicket.disabled = false;
    }
}

// Set up the combined create form or the separate edit sections.
async function loadEventEditor() {
    if (isNew) {
        editorTitle.textContent = "New event";
        document.title = "New event | Event Ticketing Admin";
    }
    try {
        const [venues, event, categories, definitions] = await Promise.all([
            requestManagedEvent("/venues"),
            isNew ? null : requestManagedEvent(eventEndpoint),
            requestManagedEvent("/event-categories").catch(() => []),
            requestManagedEvent("/event-category-definitions"),
        ]);
        const venue = detailsForm.elements.venue_id;
        venue.add(new Option("Choose a venue", ""));
        for (const option of venues) venue.add(new Option(`${option.name}, ${option.city}`, option.id));
        rememberCategoryDefinitions(definitions);
        buildCustomContentFields(definitions);
        const choices = new Map(categories.map(category => [categoryKey(category), categoryLabel(category)]));
        for (const definition of definitions) choices.set(definition.key, definition.name);
        for (const name of [...choices.values()].sort((a, b) => a.localeCompare(b))) {
            categorySelect.add(new Option(name, name));
        }
        if (event) {
            fillEventDetails(event);
            fillEventContent(event.content);
            publicLink.href = `/?event=${event.id}`;
            publicLink.hidden = false;
            sectionNav.hidden = false;
            saveDetails.hidden = false;
            saveContent.hidden = false;
        } else {
            const requested = new URLSearchParams(window.location.search).get("category");
            if (requested && choices.has(requested)) selectSavedCategory(choices.get(requested));
            setContentCategory(categorySelect.value);
            document.querySelector("#event-content-panel").hidden = false;
            createEvent.hidden = false;
        }
        editor.hidden = false;
        showStatus(editorStatus, "");
    } catch (error) {
        showStatus(editorStatus, error.message);
    }
}

// Disable fields belonging to the save in progress.
function setSaveBusy(form, button, busy) {
    form.querySelector("fieldset").disabled = busy;
    button.disabled = busy;
    form.setAttribute("aria-busy", String(busy));
}

// Create both records or update just the PostgreSQL event fields.
async function submitEventDetails(event) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(detailsForm));
    data.venue_id = Number(data.venue_id);
    if (data.starts_at === savedStart?.input) data.starts_at = savedStart.instant;
    if (isNew) {
        if (!contentForm.reportValidity()) return;
        data.content = readEventContent();
    }
    const button = isNew ? createEvent : saveDetails;
    const status = isNew ? createStatus : detailsStatus;
    setSaveBusy(detailsForm, button, true);
    if (isNew) setSaveBusy(contentForm, saveContent, true);
    showStatus(status, isNew ? "Creating event…" : "Saving details…");
    let navigating = false;
    try {
        const saved = isNew
            ? await requestManagedEvent("/admin/events", "POST", data)
            : await requestManagedEvent(eventEndpoint, "PUT", data);
        if (isNew) {
            window.location.replace(withEventListQuery(`/admin/manage-events/${saved.id}`, listQuery));
            navigating = true;
        } else {
            fillEventDetails(saved);
            showStatus(status, "Event details saved.");
        }
    } catch (error) {
        updateStartLock();
        showStatus(status, error.message);
    } finally {
        if (!navigating) {
            setSaveBusy(detailsForm, button, false);
            if (isNew) setSaveBusy(contentForm, saveContent, false);
        }
    }
}

// Save the MongoDB fields without changing the draft in Event details.
async function submitEventContent(event) {
    event.preventDefault();
    if (isNew) {
        detailsForm.requestSubmit();
        return;
    }
    const data = readEventContent();
    setSaveBusy(contentForm, saveContent, true);
    showStatus(contentStatus, "Saving public content…");
    try {
        const saved = await requestManagedEvent(eventEndpoint + "/content", "PUT", data);
        fillEventContent(saved, Object.keys(data));
        showStatus(contentStatus, "Public content saved.");
    } catch (error) {
        showStatus(contentStatus, error.message);
    } finally {
        setSaveBusy(contentForm, saveContent, false);
    }
}

for (const button of sectionButtons) button.addEventListener("click", () => showEditorSection(button));
categorySelect.addEventListener("change", () => {
    if (isNew) setContentCategory(categorySelect.value);
});
addTicket.addEventListener("click", () => openTicketForm());
cancelTicket.addEventListener("click", () => closeTicketForm(editingTicketId));
ticketForm.addEventListener("submit", submitTicketType);
detailsForm.addEventListener("submit", submitEventDetails);
contentForm.addEventListener("submit", submitEventContent);
loadEventEditor();
