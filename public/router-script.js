document.addEventListener('DOMContentLoaded', () => {
    const loginSection = document.getElementById('login-section');
    const appSection = document.getElementById('app-section');
    
    const loginForm = document.getElementById('login-form');
    const loginMessageEl = document.getElementById('login-message');
    
    const form = document.getElementById('redirect-form');
    const messageEl = document.getElementById('message');
    const tableBody = document.querySelector('#redirects-table tbody');
    const logoutBtn = document.getElementById('logout-btn');

    let currentFilter = 'all';
    let cachedRedirects = [];

    const filterAllBtn = document.getElementById('filter-all');
    const filterMultiBtn = document.getElementById('filter-multi');
    const filterOneTapBtn = document.getElementById('filter-onetap');

    if (filterAllBtn && filterMultiBtn && filterOneTapBtn) {
        filterAllBtn.addEventListener('click', () => setFilter('all'));
        filterMultiBtn.addEventListener('click', () => setFilter('multi'));
        filterOneTapBtn.addEventListener('click', () => setFilter('onetap'));
    }

    function setFilter(filter) {
        currentFilter = filter;
        if (filterAllBtn) filterAllBtn.classList.toggle('active', filter === 'all');
        if (filterMultiBtn) filterMultiBtn.classList.toggle('active', filter === 'multi');
        if (filterOneTapBtn) filterOneTapBtn.classList.toggle('active', filter === 'onetap');
        renderRedirectsTable();
    }

    function checkAuth() {
        fetch('/api/auth/status')
            .then(res => res.json())
            .then(data => {
                if (data.authenticated) {
                    showApp();
                } else {
                    showLogin();
                }
            })
            .catch(() => showLogin());
    }

    function showLogin() {
        loginSection.style.display = 'block';
        appSection.style.display = 'none';
    }

    function showApp() {
        loginSection.style.display = 'none';
        appSection.style.display = 'block';
        loadConfig();
        loadRedirects();
    }

    function loadConfig() {
        fetch('/api/config')
            .then(res => {
                if (!res.ok) throw new Error();
                return res.json();
            })
            .then(data => {
                const banner = document.getElementById('config-banner');
                if (data.baseDomain) {
                    banner.className = 'message success';
                    banner.textContent = `Custom domain is configured: ${data.baseDomain}`;
                } else if (data.isLocal) {
                    banner.className = 'message';
                    banner.textContent = `Local dev mode. Subdomains work at *.localhost`;
                } else {
                    banner.className = 'message';
                    banner.textContent = `Custom domain is NOT configured. Fallback /r/alias URLs will be used.`;
                }
                banner.style.display = 'block';
            })
            .catch(() => {});
    }

    function showMessage(msg, isError = false, el = messageEl) {
        el.textContent = msg;
        el.className = 'message ' + (isError ? 'error' : 'success');
        el.style.display = 'block';
        setTimeout(() => { el.style.display = 'none'; }, 5000);
    }

    loginForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const username = document.getElementById('username').value;
        const password = document.getElementById('password').value;

        fetch('/api/auth/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, password })
        })
        .then(async res => {
            if (res.ok) {
                loginForm.reset();
                showApp();
            } else {
                const data = await res.json();
                showMessage(data.error || 'Login failed', true, loginMessageEl);
            }
        })
        .catch(() => showMessage('Error logging in', true, loginMessageEl));
    });

    logoutBtn.addEventListener('click', () => {
        fetch('/api/auth/logout', { method: 'POST' })
            .then(() => {
                showLogin();
            });
    });

    function loadRedirects() {
        fetch('/api/redirects')
            .then(res => {
                if (res.status === 401) {
                    showLogin();
                    throw new Error('Unauthorized');
                }
                return res.json();
            })
            .then(data => {
                cachedRedirects = data;
                renderRedirectsTable();
            })
            .catch(err => console.error(err));
    }

    function renderRedirectsTable() {
        tableBody.innerHTML = '';
        let list = cachedRedirects;
        if (currentFilter === 'multi') {
            list = cachedRedirects.filter(r => !r.one_tap);
        } else if (currentFilter === 'onetap') {
            list = cachedRedirects.filter(r => Boolean(r.one_tap));
        }

        if (list.length === 0) {
            const tr = document.createElement('tr');
            tr.innerHTML = `<td colspan="7" style="text-align: center; color: #888;">No redirects in this section.</td>`;
            tableBody.appendChild(tr);
            return;
        }

        list.forEach(redirect => {
            const tr = document.createElement('tr');
            
            const statusText = redirect.active ? 'Active' : 'Disabled';
            const expText = redirect.expires_at ? new Date(redirect.expires_at).toLocaleString() : 'Never';
            const createdText = new Date(redirect.created_at).toLocaleDateString();
            const policyBadge = redirect.one_tap 
                ? '<span class="badge badge-one-tap">🔒 1-Tap Lock</span>' 
                : '<span class="badge badge-multi-user">🌐 Multi-User</span>';
            const switchPolicyText = redirect.one_tap ? 'Make Multi-User' : 'Make 1-Tap';
            
            tr.innerHTML = `
                <td><strong>${redirect.alias}</strong></td>
                <td><a href="${redirect.destination_url}" target="_blank">${redirect.destination_url}</a></td>
                <td>${policyBadge}</td>
                <td>${statusText}</td>
                <td>${expText}</td>
                <td>${createdText}</td>
                <td class="actions-cell">
                    <button data-action="copy" data-url="${redirect.redirect_url}">Copy Link</button>
                    <button class="${redirect.active ? 'danger' : 'success-btn'}" data-action="toggle" data-id="${redirect.id}" data-status="${redirect.active}">
                        ${redirect.active ? 'Disable' : 'Enable'}
                    </button>
                    <button class="secondary-btn" data-action="toggle-policy" data-id="${redirect.id}" data-onetap="${Boolean(redirect.one_tap)}">
                        ${switchPolicyText}
                    </button>
                    <button class="danger" data-action="delete" data-id="${redirect.id}">Delete</button>
                </td>
            `;
            tableBody.appendChild(tr);
        });
    }

    // Use event delegation for dynamically created buttons to comply with CSP (blocks inline onclick)
    tableBody.addEventListener('click', (e) => {
        const btn = e.target.closest('button');
        if (!btn) return;

        const action = btn.getAttribute('data-action');
        if (action === 'copy') {
            copyToClipboard(btn.getAttribute('data-url'));
        } else if (action === 'toggle') {
            const id = btn.getAttribute('data-id');
            const status = btn.getAttribute('data-status') === 'true';
            toggleStatus(id, status);
        } else if (action === 'toggle-policy') {
            const id = btn.getAttribute('data-id');
            const currentOneTap = btn.getAttribute('data-onetap') === 'true';
            togglePolicy(id, currentOneTap);
        } else if (action === 'delete') {
            const id = btn.getAttribute('data-id');
            deleteRedirect(id);
        }
    });

    form.addEventListener('submit', (e) => {
        e.preventDefault();
        
        const alias = document.getElementById('alias').value;
        const destination_url = document.getElementById('destination_url').value;
        const expires_at = document.getElementById('expires_at').value;
        const oneTapEl = document.getElementById('one_tap');
        const one_tap = oneTapEl ? (oneTapEl.value === '1') : false;

        const body = { alias, destination_url, one_tap };
        if (expires_at) {
            body.expires_at = new Date(expires_at).toISOString();
        }

        fetch('/api/redirects', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
        })
        .then(async res => {
            if (res.status === 401) return showLogin();
            const data = await res.json();
            if (res.ok) {
                showMessage(`Redirect created successfully! URL: ${data.redirect_url}`);
                form.reset();
                loadRedirects();
            } else {
                showMessage(data.error || 'Failed to create redirect.', true);
            }
        })
        .catch(err => showMessage('An error occurred.', true));
    });

    window.copyToClipboard = (text) => {
        if (navigator.clipboard && window.isSecureContext) {
            // Modern Clipboard API
            navigator.clipboard.writeText(text).then(() => {
                showMessage('Copied to clipboard!');
            }).catch(() => {
                showMessage('Failed to copy to clipboard.', true);
            });
        } else {
            // Legacy Fallback for mobile / in-app browsers
            try {
                const textArea = document.createElement("textarea");
                textArea.value = text;
                // Prevent scrolling to bottom
                textArea.style.position = "fixed";
                textArea.style.left = "-999999px";
                textArea.style.top = "-999999px";
                document.body.appendChild(textArea);
                textArea.focus();
                textArea.select();
                
                const successful = document.execCommand('copy');
                document.body.removeChild(textArea);
                
                if (successful) {
                    showMessage('Copied to clipboard!');
                } else {
                    showMessage('Failed to copy to clipboard.', true);
                }
            } catch (err) {
                showMessage('Failed to copy to clipboard.', true);
            }
        }
    };

    window.toggleStatus = (id, currentStatus) => {
        fetch(`/api/redirects/${id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ active: !currentStatus })
        })
        .then(res => {
            if (res.status === 401) return showLogin();
            if (res.ok) loadRedirects();
            else showMessage('Failed to update status', true);
        });
    };

    window.togglePolicy = (id, currentOneTap) => {
        fetch(`/api/redirects/${id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ one_tap: !currentOneTap })
        })
        .then(res => {
            if (res.status === 401) return showLogin();
            if (res.ok) {
                showMessage(`Redirect policy updated to ${!currentOneTap ? '1-Tap Protected' : 'Multi-User'}!`);
                loadRedirects();
            } else {
                showMessage('Failed to update policy', true);
            }
        });
    };

    window.deleteRedirect = (id) => {
        if (!confirm('Are you sure you want to delete this redirect?')) return;
        fetch(`/api/redirects/${id}`, { method: 'DELETE' })
        .then(res => {
            if (res.status === 401) return showLogin();
            if (res.ok) loadRedirects();
            else showMessage('Failed to delete', true);
        });
    };

    checkAuth();
});
