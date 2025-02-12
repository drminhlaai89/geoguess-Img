const express = require('express');
const path = require('path');
require('dotenv').config();

const app = express();

// Add CORS headers
app.use((req, res, next) => {
    res.header('Access-Control-Allow-Origin', 'https://data.globalvision.ch');
    res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept');
    next();
});

// Serve static files from public directory with base path
app.use('/file/Location_detection/public', express.static('public'));

// API endpoint for keys - remove the base path since this is on Render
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

// Main HTML file with base path
app.get('/file/Location_detection/public', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'public.html'));
});

// Error handling
app.use((err, req, res, next) => {
    console.error('Error:', err.stack);
    res.status(500).send('Something broke!');
});

const PORT = process.env.PORT || 3030;
app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
}); 