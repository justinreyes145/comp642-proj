import {requestManagedEvent} from "./admin-event-api.js";

const form = document.querySelector("#category-form");
const rows = document.querySelector("#category-field-rows");
const template = document.querySelector("#category-field-template");
const addField = document.querySelector("#add-category-field");
const submit = form.querySelector('button[type="submit"]');
const status = document.querySelector("#category-form-status");

// Add another unsaved field to the category definition.
function appendCategoryField() {
    const row = template.content.firstElementChild.cloneNode(true);
    row.querySelector("button").addEventListener("click", () => {
        row.remove();
        addField.disabled = false;
        addField.focus();
    });
    rows.append(row);
    addField.disabled = rows.children.length >= 8;
    row.querySelector("input").focus();
}

// Create the definition, then open a new event with it selected.
async function submitCategory(event) {
    event.preventDefault();
    const data = {
        name: form.elements.name.value.trim(),
        fields: [...rows.children].map(row => ({
            label: row.querySelector('input[name="label"]').value.trim(),
            type: row.querySelector('select[name="type"]').value,
        })),
    };
    const fieldset = form.querySelector("fieldset");
    fieldset.disabled = submit.disabled = true;
    status.textContent = "Creating category…";
    status.hidden = false;
    try {
        const saved = await requestManagedEvent("/admin/event-categories", "POST", data);
        window.location.assign(`/admin/manage-events/new?${new URLSearchParams({category: saved.key})}`);
    } catch (error) {
        status.textContent = error.message;
        fieldset.disabled = submit.disabled = false;
    }
}

addField.addEventListener("click", appendCategoryField);
form.addEventListener("submit", submitCategory);
