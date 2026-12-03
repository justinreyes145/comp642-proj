const contentForm = document.querySelector("#event-content-form");
const fields = document.querySelector("#event-content-fields");
const controls = new Map();
const customControls = new Map();
const originalRows = new WeakMap();
const sharedFields = ["ageRestriction", "schedule"];
let activeCategory = "";

// Make stable lists from comma-separated text inputs.
function readList(value) {
    return [...new Set(value.split(",").map(item => item.trim()).filter(Boolean))];
}

// Create labeled inputs using the shared content field descriptions.
function createField(name, definition) {
    const label = document.createElement("label");
    label.className = "account-field";
    label.textContent = definition.label + (definition.type === "list" ? " (comma separated)" : "");
    const input = document.createElement(definition.type === "boolean" ? "select" : "input");
    input.name = name;
    if (definition.type === "boolean") {
        input.add(new Option("Not specified", ""));
        input.add(new Option("Yes", "true"));
        input.add(new Option("No", "false"));
    } else if (definition.type === "age") {
        input.type = "number";
        input.min = "0";
        input.max = "120";
        input.step = "1";
        input.placeholder = "0 for all ages";
    } else {
        input.maxLength = definition.type === "list" ? 2020 : definition.length || 100;
    }
    input.required = Boolean(definition.required);
    label.append(input);
    return {label, input};
}

// Read one control while preserving the distinction between missing and zero.
function readField(input, definition) {
    const value = input.value.trim();
    if (definition.type === "list") return readList(value);
    if (definition.type === "boolean") return value ? value === "true" : null;
    if (definition.type === "age") return value ? Number(value) : null;
    return value || null;
}

// Add an editable schedule item or speaker without discarding stored metadata.
function addRow(container, definition, value = {}) {
    const row = document.createElement("div");
    row.className = "category-editor-row";
    originalRows.set(row, value);
    for (const column of definition.columns) {
        const {label, input} = createField(column.name, column);
        input.value = Array.isArray(value[column.name]) ? value[column.name].join(", ") : value[column.name] ?? "";
        row.append(label);
    }
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "button-secondary";
    remove.textContent = `Remove ${definition.singular}`;
    remove.addEventListener("click", () => {
        row.remove();
        container.nextElementSibling.focus();
    });
    row.append(remove);
    container.append(row);
    return row;
}

// Build the content controls once so changing categories can keep open drafts.
for (const [name, definition] of Object.entries(eventContentFields)) {
    const group = document.createElement("fieldset");
    group.className = "category-content-field event-editor-wide";
    if (definition.type === "rows") {
        const legend = document.createElement("legend");
        legend.textContent = definition.label;
        const rows = document.createElement("div");
        const add = document.createElement("button");
        add.type = "button";
        add.className = "button-secondary";
        add.textContent = `Add ${definition.singular}`;
        add.addEventListener("click", () => addRow(rows, definition).querySelector("input").focus());
        group.append(legend, rows, add);
        controls.set(name, {group, rows, definition});
    } else {
        const {label, input} = createField(name, definition);
        group.append(label);
        controls.set(name, {group, input, definition});
    }
    fields.append(group);
}

// Build the editable fields from each stored category definition.
export function buildCustomContentFields(definitions) {
    for (const definition of definitions) {
        if (!definition.fields.length) continue;
        const group = document.createElement("fieldset");
        group.className = "category-content-field event-editor-wide event-editor-fields";
        group.hidden = group.disabled = true;
        const inputs = new Map();
        for (const field of definition.fields) {
            const {label, input} = createField(field.key, field);
            group.append(label);
            inputs.set(field.key, {input, field});
        }
        fields.append(group);
        customControls.set(definition.key, {group, inputs, storageKey: definition.storage_key, saved: {}});
    }
}

// Show and enable only shared fields and fields for the current category.
export function setContentCategory(category) {
    activeCategory = categoryKey(category);
    const active = new Set([...sharedFields, ...categoryFieldNames(category)]);
    for (const [name, {group}] of controls) {
        group.hidden = !active.has(name);
        group.disabled = group.hidden;
    }
    for (const [key, {group}] of customControls) {
        group.hidden = group.disabled = key !== activeCategory;
    }
}

// Apply stored data, or just the subset returned from a successful save.
export function fillEventContent(content, keys = null) {
    for (const key of keys || ["description", "tags", ...controls.keys()]) {
        if (key === "attributes") continue;
        if (key === "description" || key === "tags") {
            const value = content[key];
            contentForm.elements[key].value = Array.isArray(value) ? value.join(", ") : value ?? "";
            continue;
        }
        const {definition, rows, input} = controls.get(key);
        const value = content[key];
        if (rows) {
            rows.replaceChildren();
            for (const entry of value || []) addRow(rows, definition, entry);
        } else {
            input.value = Array.isArray(value) ? value.join(", ") : value ?? "";
        }
    }
    for (const [category, entry] of customControls) {
        if (keys && (!keys.includes("attributes") || category !== activeCategory)) continue;
        entry.saved = content.categoryData?.[entry.storageKey] || {};
        for (const [key, {input}] of entry.inputs) {
            input.value = entry.saved[key] ?? "";
        }
    }
}

// Omit other categories' fields so saves can preserve their stored content.
export function readEventContent() {
    const content = {
        description: contentForm.elements.description.value.trim(),
        tags: readList(contentForm.elements.tags.value),
    };
    for (const [name, {group, definition, rows, input}] of controls) {
        if (group.disabled) continue;
        content[name] = rows ? [...rows.children].map(row => {
            const entry = {...originalRows.get(row)};
            for (const column of definition.columns) {
                const value = readField(row.querySelector(`input[name="${column.name}"]`), column);
                entry[column.name] = value ?? "";
            }
            return entry;
        }) : readField(input, definition);
    }
    const custom = customControls.get(activeCategory);
    if (custom) {
        content.attributes = {};
        for (const [key, {input, field}] of custom.inputs) {
            const value = readField(input, field);
            if (value !== null || Object.hasOwn(custom.saved, key)) content.attributes[key] = value;
        }
    }
    return content;
}
