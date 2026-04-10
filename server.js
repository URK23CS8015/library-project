require('dotenv').config();
const http = require('http');
const fs = require('fs');
const path = require('path');
const { MongoClient, ObjectId } = require('mongodb');
const { GoogleGenerativeAI } = require("@google/generative-ai");

let db;
let booksData = [];
let transactionsData = [];

const resolveDbId = id => ObjectId.isValid(id) ? new ObjectId(id) : id;

// CREATE SERVER FIRST
const server = http.createServer(async (req, res) => {
    const { method, url } = req;
    const cleanUrl = url.split('?')[0];

    // DB or fallback check
    if (!db && booksData.length === 0) {
        res.writeHead(503, { 'Content-Type': 'text/plain' });
        return res.end("Server is starting, please refresh in a moment...");
    }

    // ================= FRONTEND =================
    if (method === 'GET' && !cleanUrl.startsWith('/api')) {
        let filePath = path.join(__dirname, 'public', cleanUrl === '/' ? 'index.html' : cleanUrl);

        fs.readFile(filePath, (err, content) => {
            if (err) {
                res.writeHead(404, { 'Content-Type': 'text/plain' });
                res.end("Not Found");
            } else {
                res.writeHead(200);
                res.end(content);
            }
        });
        return;
    }

    // ================= GET DASHBOARD =================
    if (cleanUrl === '/api/data' && method === 'GET') {
        try {
            const books = db
                ? await db.collection('books').find().toArray()
                : booksData;
            const transactions = db
                ? await db.collection('transactions').find().sort({ _id: -1 }).toArray()
                : transactionsData;

            const stats = {
                totalBooks: books.reduce((a, b) => a + (parseInt(b.total) || 0), 0),
                available: books.reduce((a, b) => a + (parseInt(b.copies) || 0), 0),
                issued: transactions.filter(t => t.status === 'Issued').length
            };

            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ books, transactions, stats }));
        } catch (err) {
            res.writeHead(500);
            res.end(JSON.stringify({ error: "Error fetching data" }));
        }
    }

    // ================= ADD BOOK =================
    else if (cleanUrl === '/api/books' && method === 'POST') {
        let body = '';
        req.on('data', c => body += c);

        req.on('end', async () => {
            try {
                const b = JSON.parse(body);

                if (!b.title || !b.author || !b.total) {
                    res.writeHead(400);
                    return res.end(JSON.stringify({ error: "Missing fields" }));
                }

                const newBook = {
                    _id: Date.now().toString(),
                    title: b.title,
                    author: b.author,
                    isbn: b.isbn || '',
                    total: parseInt(b.total),
                    copies: parseInt(b.total),
                    status: 'Available'
                };

                if (db) {
                    await db.collection('books').insertOne(newBook);
                } else {
                    booksData.push(newBook);
                }

                res.writeHead(201, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: true }));
            } catch {
                res.writeHead(500);
                res.end(JSON.stringify({ error: "Error adding book" }));
            }
        });
    }

    // ================= ISSUE BOOK =================
    else if (cleanUrl === '/api/issue' && method === 'POST') {
        let body = '';
        req.on('data', c => body += c);

        req.on('end', async () => {
            try {
                const { bookId, member } = JSON.parse(body);

                const book = db
                    ? await db.collection('books').findOne({ _id: resolveDbId(bookId) })
                    : booksData.find(b => b._id === bookId);

                if (!book || book.copies <= 0) {
                    res.writeHead(400);
                    return res.end(JSON.stringify({ error: "Book not available" }));
                }

                const now = new Date();
                const due = new Date();
                due.setDate(now.getDate() + 7);

                if (db) {
                    await db.collection('books').updateOne(
                        { _id: resolveDbId(bookId) },
                        { $inc: { copies: -1 } }
                    );
                } else {
                    book.copies -= 1;
                }

                const newTx = {
                    tid: `T${Date.now()}`,
                    book: book.title,
                    member: member,
                    issueDate: now.toLocaleDateString(),
                    dueDate: due.toLocaleDateString(),
                    status: 'Issued',
                    fine: '-'
                };

                if (db) {
                    await db.collection('transactions').insertOne(newTx);
                } else {
                    transactionsData.unshift(newTx);
                }

                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: true }));
            } catch {
                res.writeHead(500);
                res.end(JSON.stringify({ error: "Error issuing book" }));
            }
        });
    }

    // ================= RETURN BOOK =================
    else if (cleanUrl === '/api/return' && method === 'POST') {
        let body = '';
        req.on('data', c => body += c);

        req.on('end', async () => {
            try {
                const { tid } = JSON.parse(body);

                const tx = db
                    ? await db.collection('transactions').findOne({ tid })
                    : transactionsData.find(t => t.tid === tid);

                if (!tx) {
                    res.writeHead(404);
                    return res.end(JSON.stringify({ error: "Transaction not found" }));
                }

                const today = new Date();
                const dueDate = new Date(tx.dueDate);

                let fineAmt = 0;

                if (today > dueDate) {
                    const diff = Math.abs(today - dueDate);
                    const days = Math.ceil(diff / (1000 * 60 * 60 * 24));
                    const rate = parseFloat(process.env.DAILY_FINE_RATE) || 10;
                    fineAmt = days * rate;
                }

                if (db) {
                    await db.collection('transactions').updateOne(
                        { tid },
                        { $set: { status: 'Returned', fine: fineAmt > 0 ? `₹${fineAmt}` : '-' } }
                    );
                    await db.collection('books').updateOne(
                        { title: tx.book },
                        { $inc: { copies: 1 } }
                    );
                } else {
                    tx.status = 'Returned';
                    tx.fine = fineAmt > 0 ? `₹${fineAmt}` : '-';
                    const book = booksData.find(b => b.title === tx.book);
                    if (book) book.copies += 1;
                }

                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: true }));
            } catch {
                res.writeHead(500);
                res.end(JSON.stringify({ error: "Error returning book" }));
            }
        });
    }

    // ================= AI RECOMMEND =================
    else if (cleanUrl === '/api/ai/recommend' && method === 'POST') {
        let body = '';
        req.on('data', chunk => body += chunk);

        req.on('end', async () => {
            try {
                const { favoriteGenre } = JSON.parse(body);
                const apiKey = process.env.AI_API_KEY;

                if (!apiKey || apiKey === 'your_new_api_key') {
                    throw new Error('API key not configured');
                }

                const prompt = `Suggest 3 popular ${favoriteGenre} books with author names in short bullet points.`;
                
                try {
                    const genAI = new GoogleGenerativeAI(apiKey);
                    const model = genAI.getGenerativeModel({ model: 'gemini-pro' });
                    const result = await model.generateContent(prompt);
                    
                    let responseText = '';
                    if (result && result.response) {
                        if (typeof result.response.text === 'function') {
                            responseText = result.response.text();
                        } else if (typeof result.response === 'string') {
                            responseText = result.response;
                        }
                    }
                    
                    if (responseText) {
                        res.writeHead(200, { 'Content-Type': 'application/json' });
                        return res.end(JSON.stringify({ suggestion: responseText }));
                    }
                } catch (apiErr) {
                    console.warn('⚠️ Google API failed, using mock recommendations:', apiErr.message);
                }

                // Mock recommendations as fallback
                const mockRecommendations = {
                    'science fiction': '• Dune by Frank Herbert\n• The Foundation by Isaac Asimov\n• Neuromancer by William Gibson',
                    'mystery': '• The Girl with the Dragon Tattoo by Stieg Larsson\n• Murder on the Orient Express by Agatha Christie\n• The Big Sleep by Raymond Chandler',
                    'history': '• Sapiens by Yuval Noah Harari\n• A Brief History of Time by Stephen Hawking\n• The Silk Roads by Peter Frankopan',
                    'romance': '• Pride and Prejudice by Jane Austen\n• The Notebook by Nicholas Sparks\n• Outlander by Diana Gabaldon',
                    'fantasy': '• The Lord of the Rings by J.R.R. Tolkien\n• Harry Potter by J.K. Rowling\n• Game of Thrones by George R.R. Martin',
                    'adventure': '• Treasure Island by Robert Louis Stevenson\n• Robinson Crusoe by Daniel Defoe\n• Journey to the Center of the Earth by Jules Verne'
                };

                const genre = favoriteGenre.toLowerCase();
                const recommendation = mockRecommendations[genre] || 
                    `• Popular books in ${favoriteGenre}\n• Check our library database for available titles\n• Ask the librarian for personalized recommendations`;

                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ suggestion: recommendation }));

            } catch (err) {
                console.error('AI error:', err.message);
                const fallback = `📚 Popular ${favoriteGenre || 'book'} recommendations:\n• Check our library catalog\n• Visit the reference desk for curated suggestions`;
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ suggestion: fallback }));
            }
        });
    }

    // ================= DEFAULT =================
    else {
        res.writeHead(404);
        res.end("Route Not Found");
    }
});

server.on('error', err => {
    if (err.code === 'EADDRINUSE') {
        const port = process.env.PORT || 3000;
        console.error(`❌ Port ${port} is already in use. Stop the process using that port or change PORT in .env.`);
    } else {
        console.error('❌ Server error:', err);
    }
    process.exit(1);
});

// ================= START SERVER =================
const isMongoUriValid = uri => typeof uri === 'string' && /^mongodb(\+srv)?:\/\//.test(uri);

async function startSystem() {
    let mongoConnected = false;
    const mongoUri = process.env.MONGO_URI;

    if (isMongoUriValid(mongoUri)) {
        try {
            const client = new MongoClient(mongoUri);
            await client.connect();
            db = client.db('LibraryDB');
            mongoConnected = true;
            console.log("✅ MongoDB Connected");
        } catch (err) {
            console.error("❌ MongoDB Connection Error:", err);
        }
    } else {
        console.warn('⚠️ MONGO_URI is missing or invalid. Skipping MongoDB connection and using local fallback.');
    }

    if (!mongoConnected) {
        const fallbackPath = path.join(__dirname, 'books.json');
        try {
            const data = JSON.parse(fs.readFileSync(fallbackPath, 'utf8'));
            booksData = (data.books || []).map(book => ({
                _id: book.id ? book.id.toString() : Date.now().toString(),
                title: book.title,
                author: book.author,
                isbn: book.isbn || '',
                total: book.total || 0,
                copies: book.copies !== undefined ? book.copies : (book.total || 0),
                status: book.status || 'Available'
            }));
            transactionsData = (data.transactions || []).map(tx => ({
                tid: tx.tid || `T${Date.now()}`,
                book: tx.book,
                member: tx.member,
                issueDate: tx.issueDate,
                dueDate: tx.dueDate,
                status: tx.status || 'Issued',
                fine: tx.fine || '-'
            }));
            console.log('⚠️ Running in local fallback mode using books.json');
        } catch (loadErr) {
            console.error('❌ Fallback load error:', loadErr);
        }
    }

    const PORT = process.env.PORT || 3000;
    server.listen(PORT, () => {
        if (mongoConnected) {
            console.log(`🚀 Server running at http://localhost:${PORT}`);
        } else {
            console.log(`🚀 Server running at http://localhost:${PORT} (fallback mode)`);
        }
    });
}

startSystem();