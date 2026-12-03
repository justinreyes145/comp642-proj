// Revoke the current session before returning to public browsing.
async function signOut(event) {
    const button = event.currentTarget;
    button.disabled = true;
    try {
        const response = await fetch("/auth/logout", { method: "POST" });
        if (!response.ok) throw new Error("Sign-out failed.");
        window.location.assign("/");
    } catch {
        button.textContent = "Retry sign out";
        button.disabled = false;
    }
}

// Show account links that match the active session and role.
async function loadAccountNavigation() {
    const signIn = document.querySelector("#sign-in-nav");
    const signOutButton = document.querySelector("#sign-out-nav");
    const adminNav = document.querySelector("#admin-nav");
    const ordersNav = document.querySelector("#my-orders-nav");

    if (!signIn) return null;

    try {
        const response = await fetch("/auth/me", {
            cache: "no-store"
        });

        if (!response.ok) return null;

        const user = await response.json();

        signIn.hidden = true;
        signOutButton.hidden = false;

        if (adminNav) {
            adminNav.hidden = user.role !== "admin";
        }

        if (ordersNav) {
            ordersNav.hidden = user.role !== "customer";
        }

        signOutButton.addEventListener("click", signOut);
        return user;

    } catch (error) {
        console.error("Navigation error:", error);
        return null;
    }
}

// Restore a guest's intended customer page after sign-in.
function accountReturnPath() {
    const next = new URLSearchParams(window.location.search).get("next");
    if (!next) return "";
    try {
        const target = new URL(next, window.location.origin);
        if (target.origin !== window.location.origin) return "";
        if (target.pathname === "/orders") return "/orders";
        if (target.pathname === "/" && /^[1-9][0-9]*$/.test(target.searchParams.get("event") || "")) {
            return target.pathname + target.search;
        }
    } catch {
        return "";
    }
    return "";
}

// Configure the shared form for customer signup or sign-in.
function setupAccountForm() {
    const form = document.querySelector("#account-form");
    if (!form) return;

    const isSignup = window.location.pathname === "/signup";
    const returnPath = accountReturnPath();
    const switchLink = document.querySelector("#account-switch");
    const returnQuery = returnPath ? `?${new URLSearchParams({next: returnPath})}` : "";
    const button = form.querySelector("button");
    const feedback = document.querySelector("#account-status");
    if (isSignup) {
        document.title = "Create account | Event Ticketing";
        document.querySelector("#account-title").textContent = "Create a customer account";
        document.querySelector("#name-field").hidden = false;
        form.elements.name.disabled = false;
        form.elements.name.required = true;
        form.elements.password.autocomplete = "new-password";
        form.elements.password.minLength = 8;
        button.textContent = "Create account";
        switchLink.textContent = "Back to sign in";
        switchLink.href = "/login" + returnQuery;
    } else if (new URLSearchParams(window.location.search).has("created")) {
        feedback.textContent = "Account created. Sign in to continue.";
        feedback.hidden = false;
    }
    if (!isSignup) switchLink.href = "/signup" + returnQuery;
    form.hidden = false;

    // Send credentials in the request body and navigate after success.
    form.addEventListener("submit", async (event) => {
        event.preventDefault();
        feedback.hidden = true;
        button.disabled = true;
        try {
            const response = await fetch(isSignup ? "/auth/signup" : "/auth/login", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(Object.fromEntries(new FormData(form))),
            });
            const account = await response.json();
            if (!response.ok) {
                throw new Error(typeof account.detail === "string" ? account.detail : "Check the fields and try again.");
            }
            const signupQuery = new URLSearchParams({created: "1"});
            if (returnPath) signupQuery.set("next", returnPath);
            const destination = isSignup ? `/login?${signupQuery}` : account.role === "admin" ? "/admin" : returnPath || "/";
            window.location.assign(destination);
        } catch (error) {
            feedback.textContent = error instanceof TypeError ? "The server could not be reached. Try again." : error.message;
            feedback.classList.add("account-error");
            feedback.hidden = false;
            button.disabled = false;
        }
    });
}

const accountSession = loadAccountNavigation();
setupAccountForm();
