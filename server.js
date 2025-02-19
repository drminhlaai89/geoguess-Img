const express = require('express');
const cors = require('cors');   
require('dotenv').config();

const OpenAI = require("openai");

const openai = new OpenAI(process.env.OPENAI_API_KEY);

const app = express();

// CORS for your domain
app.use(cors());
app.use(express.json({ limit: '50mb' })); // Adjust the limit as needed
app.use(express.urlencoded({ extended: true, limit: '50mb' }));


app.post('/api/predict', async (req, res) => {
    try {
        const { base64Data } = req.body;
        const response = await fetch('https://api.openai.com/v1/chat/completions', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${process.env.OPENAI_API_KEY}`
            },
            body: JSON.stringify({
                model: "gpt-4o-2024-11-20",
                messages: [
                    {
                        role: "user",
                        content: [
                            {
                                type: "text",
                                text: `As a geoguessing expert, analyze this image in detail:

1) Key Observations (analyze ALL of these):
   • Location Type & Setting:
     - Identify exact type of waterway/road/location
     - Note specific infrastructure (ferry terminals, ports, bridges)
     - Describe surrounding buildings and structures
     - Analyze urban/rural characteristics
     - Document any visible landmarks

   • Transportation Details:
     - Record all visible vehicle types and numbers
     - Note any vessel names, numbers, or registrations
     - Identify transport routes and directions
     - Document passenger types and patterns
     - Analyze traffic/movement patterns

   • Local Identifiers:
     - Read and record ALL text visible (signs, boats, buildings)
     - Note any regional/local style indicators
     - Document architectural characteristics
     - Identify local business types
     - Look for administrative/district markers

   • Environmental Markers:
     - Record specific vegetation types
     - Note water conditions and characteristics
     - Document weather and lighting details
     - Describe terrain features
     - Analyze development patterns

2) Location Analysis:
   • Identify most specific location possible based on visible evidence
   • Cross-reference multiple indicators (text, style, environment)
   • Note any unique or distinctive features
   • Consider local context and patterns
   • Estimate relative distances to known points

3) REQUIRED: End with coordinates in this exact format:
{latitude:XX.XXXX, longitude:YY.YYYY}

Provide coordinates based on the strongest visible evidence.
If location is approximate, use the most reliable indicators seen.
YOU MUST ALWAYS INCLUDE COORDINATES AT THE END.`
                            },
                            {
                                type: "image_url",
                                image_url: {
                                    url: `data:image/jpeg;base64,${base64Data}`,
                                }
                            }
                        ]
                    }
                ],
                max_tokens: 1000
            })
        });

        if (!response.ok) {
            const errorData = await response.text();
            console.error('API Response:', errorData);
            throw new Error(`OpenAI API request failed: ${response.status} - ${errorData}`);
        }

        const data = await response.json();
        res.json(data);
    } catch (error) {
        console.error('Prediction proxy error:', error);
        res.status(500).json({ error: 'Prediction proxy error' });
    }
});

const PORT = process.env.PORT || 3030;
app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
}); 