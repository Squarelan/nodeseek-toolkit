(() => {
    // Load before the fixture so setup failures remain visible in regression reports.
    window.fixtureErrors = [];
    const record = message => {
        window.fixtureErrors.push(String(message));
        window.fixtureErrors = window.fixtureErrors.slice(-16);
    };
    window.addEventListener('error', event => {
        record(event.error?.stack || event.message || `Resource failed: ${event.target?.src || event.target?.href || 'unknown'}`);
    }, true);
    window.addEventListener('unhandledrejection', event => record(event.reason?.stack || event.reason));
})();
