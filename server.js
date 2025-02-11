const express = require('express');
const path = require('path');
require('dotenv').config();

const app = express();

// Add CORS headers for localhost
app.use((req, res, next) => {
    res.header('Access-Control-Allow-Origin', 'http://localhost:3030');
    res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept');
    next();
});

// Serve static files from public directory
app.use(express.static('public'));

// Serve js files from js directory
app.use('/js', express.static(path.join(__dirname, 'js')));

// API endpoint for keys - move this BEFORE the static file serving
app.get('/api/keys', (req, res) => {
    try {
        res.json({
            maptilerKey: process.env.MAPTILER_KEY,
            openaiKey: process.env.OPENAI_API_KEY
        });
    } catch (error) {
        console.error('Error sending API keys:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Main HTML file
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'public.html'));
});

// Add 404 handler
app.use((req, res, next) => {
    if (req.path.includes('favicon.ico')) {
        res.status(204).end();
    } else {
        res.status(404).send('Not found');
    }
});

// Error handling
app.use((err, req, res, next) => {
    console.error('Error:', err.stack);
    res.status(500).send('Something broke!');
});

const PORT = process.env.PORT || 3030;
app.listen(PORT, 'localhost', () => {
    console.log(`Server running on http://localhost:${PORT}`);
}); 