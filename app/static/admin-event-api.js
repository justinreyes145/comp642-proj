// Keep only the event list's supported search and cursor parameters.
export function eventListQuery() {
    const current = new URLSearchParams(window.location.search);
    const query = new URLSearchParams();
    for (const name of ["q", "after", "before"]) {
        const value = current.get(name)?.trim();
        if (value) query.set(name, value);
    }
    return query;
}

// Append list context to a local page URL when search or paging is active.
export function withEventListQuery(path, query) {
    const params = query.toString();
    return params ? `${path}?${params}` : path;
}

// Request admin event data and surface validation and session errors.
export async function requestManagedEvent(path, method = "GET", body) {
    const response = await fetch(path, body === undefined ? {method} : {
        method,
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify(body),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) {
        if (response.status === 401) document.querySelector("#sign-in-nav").hidden = false;
        const detail = Array.isArray(data?.detail) ? data.detail[0]?.msg : data?.detail;
        throw new Error(detail || "Could not complete the event request. Refresh the page and try again.");
    }
    return data;
}
