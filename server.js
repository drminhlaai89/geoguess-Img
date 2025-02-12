const express = require('express');
require('dotenv').config();

const app = express();

// CORS for your domain
app.use((req, res, next) => {
    res.header('Access-Control-Allow-Origin', 'https://data.globalvision.ch');
    res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept');
    next();
});

// Just the API endpoint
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

const PORT = process.env.PORT || 3030;
app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
}); 