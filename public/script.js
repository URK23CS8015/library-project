let booksData = [];
let txData = [];

// 1. Initial Load
async function loadDashboardData() {
    try {
        const res = await fetch('/api/data');
        const data = await res.json();
        booksData = data.books || [];
        txData = data.transactions || [];

        document.getElementById('total-count').innerText = data.stats.totalBooks || 0;
        document.getElementById('avail-count').innerText = data.stats.available || 0;
        document.getElementById('issued-count').innerText = data.stats.issued || 0;

        renderBooks('All'); 
        renderTransactions();
        populateSelects();
    } catch (err) { console.error("Load Error", err); }
}

// 2. Render Book Collection
function renderBooks(filter = 'All', searchTerm = '') {
    const grid = document.getElementById('book-grid');
    
    let filtered = booksData.filter(b => {
        if (!b.title || b.title === 'undefined' || !b.total || b.total == 0) return false; 
        const matchesFilter = filter === 'All' || (filter === 'Available' ? b.copies > 0 : b.copies === 0);
        const matchesSearch = b.title.toLowerCase().includes(searchTerm.toLowerCase());
        return matchesFilter && matchesSearch;
    });

    grid.innerHTML = filtered.map(book => `
        <div class="col-md-3 mb-4">
            <div class="card book-card border-0 shadow-sm h-100 p-2">
                <div class="row g-0 align-items-center">
                    <div class="col-4">
                        <img src="https://picsum.photos/seed/${book.isbn || 'default'}/150/220" class="img-fluid rounded" style="height:110px; width:100%; object-fit:cover;">
                    </div>
                    <div class="col-8 ps-3">
                        <h6 class="fw-bold mb-1 text-truncate" style="font-size:0.9rem">${book.title}</h6>
                        <p class="text-muted mb-1" style="font-size:0.7rem">by ${book.author || 'Unknown'}</p>
                        <span class="badge ${book.copies > 0 ? 'bg-success-light text-success' : 'bg-danger-light text-danger'}" style="font-size:0.6rem">
                            ${book.copies > 0 ? 'Available' : 'Out of Stock'}
                        </span>
                        <div class="mt-1"><small style="font-size:0.6rem" class="text-muted">${book.copies || 0}/${book.total || 0} copies</small></div>
                    </div>
                </div>
            </div>
        </div>`).join('');
}

// 3. Render Transaction Table
function renderTransactions() {
    const table = document.getElementById('recent-transaction-table');
    
    const validTransactions = txData.filter(t => {
        if (!t.tid || t.tid === 'undefined' || t.tid === 'N/A') return false;
        if (!t.book || t.book === 'undefined' || t.book === 'Deleted Book') return false;
        if (t.fine === 'undefined') return false;
        return true;
    });

    table.innerHTML = validTransactions.slice(0, 5).map(t => `
        <tr>
            <td class="fw-bold text-primary small">${t.tid}</td>
            <td class="small">${t.book}</td>
            <td class="small">${t.member || 'Unknown'}</td>
            <td class="small">${t.issueDate || '-'}</td>
            <td class="small text-danger fw-bold">${t.dueDate || '-'}</td>
            <td><span class="badge ${t.status === 'Issued' ? 'bg-danger-light text-danger' : 'bg-success-light text-success'} rounded-pill x-small">${t.status}</span></td>
            <td class="fw-bold small">${t.fine || '-'}</td>
        </tr>`).join('');
}

// 4. Form Actions
async function addBook(event) {
    event.preventDefault(); 
    const b = {
        title: document.getElementById('add-title').value,
        author: document.getElementById('add-author').value,
        isbn: document.getElementById('add-isbn').value,
        total: document.getElementById('add-copies').value
    };
    await fetch('/api/books', { method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(b) });
    bootstrap.Modal.getInstance(document.getElementById('addBookModal')).hide();
    document.getElementById('addBookForm').reset();
    loadDashboardData();
}

async function issueBook(event) {
    event.preventDefault();
    const data = {
        bookId: document.getElementById('issueBookSelect').value,
        member: document.getElementById('issue-member').value
    };
    if (!data.bookId) return alert("Please select a book!");
    await fetch('/api/issue', { method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(data) });
    bootstrap.Modal.getInstance(document.getElementById('issueBookModal')).hide();
    document.getElementById('issueBookForm').reset();
    loadDashboardData();
}

async function returnBook(event) {
    event.preventDefault();
    const tid = document.getElementById('returnBookSelect').value;
    if (!tid) return alert("Select a transaction");
    await fetch('/api/return', { method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({ tid }) });
    bootstrap.Modal.getInstance(document.getElementById('returnBookModal')).hide();
    document.getElementById('returnBookForm').reset();
    loadDashboardData();
}

// 5. Populate Modals
function populateSelects() {
    const issueSel = document.getElementById('issueBookSelect');
    const returnSel = document.getElementById('returnBookSelect');
    
    if (issueSel) {
        const validBooks = booksData.filter(b => b.copies > 0 && b.title && b.title !== 'undefined');
        issueSel.innerHTML = `<option value="" disabled selected>-- Select a Book --</option>` + 
            validBooks.map(b => `<option value="${b._id}">${b.title}</option>`).join('');
    }
    if (returnSel) {
        const validReturns = txData.filter(t => t.status === 'Issued' && t.book && t.book !== 'undefined');
        returnSel.innerHTML = `<option value="" disabled selected>-- Select Record --</option>` + 
            validReturns.map(t => `<option value="${t.tid}">${t.book} (${t.member})</option>`).join('');
    }
}

// 6. AI Smart Assistant
async function askAI() {
    const inputField = document.getElementById('ai-genre-input');
    const responseBox = document.getElementById('ai-response-box');
    const genre = inputField.value.trim();

    if (!genre) return alert("Please enter a genre first!");

    responseBox.classList.remove('d-none');
    responseBox.innerHTML = `<i class="fas fa-spinner fa-spin text-warning me-2"></i> Asking Gemini AI...`;

    try {
        const res = await fetch('/api/ai/recommend', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ favoriteGenre: genre })
        });

        const data = await res.json();

        // This will now show EXACTLY why Google is rejecting the request if it fails
        if (data.error) {
            responseBox.innerHTML = `<span class="text-danger"><i class="fas fa-exclamation-triangle me-2"></i> <strong>Error:</strong> ${data.error}</span>`;
        } else {
            const formattedText = data.suggestion
                .replace(/\*\*(.*?)\*\*/g, '<strong class="text-primary">$1</strong>') 
                .replace(/\*/g, '•') 
                .replace(/\n/g, '<br>'); 

            responseBox.innerHTML = `
                <div class="border-start border-4 border-warning ps-3">
                    <strong class="d-block mb-2 text-dark"><i class="fas fa-robot text-warning me-2"></i> Recommendations for "${genre}":</strong>
                    <span style="font-size: 0.9rem;" class="text-dark">${formattedText}</span>
                </div>
            `;
            inputField.value = ''; 
        }
    } catch (err) {
        responseBox.innerHTML = `<span class="text-danger">Server connection failed. Please make sure the server is running.</span>`;
    }
}

window.onload = loadDashboardData;