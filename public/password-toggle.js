document.querySelectorAll("[data-password-toggle]").forEach(button => {
    const input = document.getElementById(button.dataset.passwordToggle);
    if (!input) return;

    button.addEventListener("click", () => {
        const showPassword = input.type === "password";
        input.type = showPassword ? "text" : "password";
        button.textContent = showPassword ? "Ocultar" : "Mostrar";
        button.setAttribute("aria-label", `${showPassword ? "Ocultar" : "Mostrar"} senha`);
        button.setAttribute("aria-pressed", String(showPassword));
    });
});
