console.log("AUTH.JS IS LOADING!");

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

    if (!signIn) return;

    try {
        const response = await fetch("/auth/me", {
            cache: "no-store"
        });

        console.log("Authentication response:", response.status);

        if (!response.ok) return;

        const user = await response.json();

        console.log("Signed-in user:", user);
        console.log("User role:", user.role);

        signIn.hidden = true;
        signOutButton.hidden = false;

        if (adminNav) {
            adminNav.hidden = user.role !== "admin";
        }

        if (ordersNav) {
            ordersNav.hidden = user.role !== "customer";
        }

        signOutButton.addEventListener("click", signOut);

    } catch (error) {
        console.error("Navigation error:", error);
    }
}

// Configure the shared form for customer signup or sign-in.
function setupAccountForm() {
    const form = document.querySelector("#account-form");
    if (!form) return;

    const isSignup = window.location.pathname === "/signup";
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
        const switchLink = document.querySelector("#account-switch");
        switchLink.textContent = "Back to sign in";
        switchLink.href = "/login";
    } else if (new URLSearchParams(window.location.search).has("created")) {
        feedback.textContent = "Account created. Sign in to continue.";
        feedback.hidden = false;
    }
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
            const destination = isSignup ? "/login?created=1" : account.role === "admin" ? "/admin" : "/";
            window.location.assign(destination);
        } catch (error) {
            feedback.textContent = error instanceof TypeError ? "The server could not be reached. Try again." : error.message;
            feedback.classList.add("account-error");
            feedback.hidden = false;
            button.disabled = false;
        }
    });
}

loadAccountNavigation();
setupAccountForm();
