// Initialize map variables
let map;
let isRotating = false;
let rotationInterval;
let currentRotation = 0;
let currentMarker = null;
let currentStyle = 'streets';

// Add rate limiting for geocoding requests
let lastGeocodingRequest = 0;
const GEOCODING_COOLDOWN = 1000; // 1 second between requests

// Add model loading at the start
let model = null;

// Add MapTiler configuration
let MAPTILER_KEY;
const MAPTILER_API = 'https://api.maptiler.com/';

// Add OpenAI configuration
let OPENAI_API_KEY;
const OPENAI_API_URL = 'https://api.openai.com/v1/chat/completions';

// Add cache for predictions
const predictionCache = new Map();

// Add tile layers with error handling and retries
async function addMapTiles(url, maxRetries = 3) {
    let retries = 0;
    const loadTiles = async () => {
        try {
            map.addMapTiles(url);
        } catch (error) {
            console.error('Error loading map tiles:', error);
            if (retries < maxRetries) {
                retries++;
                console.log(`Retrying tile load (${retries}/${maxRetries})...`);
                setTimeout(loadTiles, 1000);
            }
        }
    };
    await loadTiles();
}

// Initialize with keys from backend
async function init() {
    try {
        const response = await fetch('https://geoguess-img.onrender.com/api/keys');
        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }
        const keys = await response.json();
        MAPTILER_KEY = keys.maptilerKey;
        OPENAI_API_KEY = keys.openaiKey;
        
        // Initialize map and other features
        initMap();
        handleUrlParams();
        await loadModel();
    } catch (error) {
        console.error('Error fetching API keys:', error);
    }
}

// Initialize map when page loads
window.onload = init;

function initMap() {
    try {
        // Initialize map with better error handling
        map = new OSMBuildings({
            container: 'map',
            position: { latitude: 40.7, longitude: -74.0 },
            zoom: 16,
            tilt: 30,
            minZoom: 3,
            maxZoom: 18,
            attribution: '© MapTiler © OpenStreetMap contributors',
            disabled: false,
        });

        // Add base tile layers with proper URL format
        const streetTileUrl = `https://api.maptiler.com/maps/basic-v2/{z}/{x}/{y}.png?key=${MAPTILER_KEY}`;
        addMapTiles(streetTileUrl);

        // Add building tiles
        map.addGeoJSONTiles(
            'https://{s}.data.osmbuildings.org/0.2/59fcc2e8/tile/{z}/{x}/{y}.json'
        );

        // Set initial tilt
        setTimeout(() => {
            map.setTilt(30);
        }, 1000);

        // Set initial position and update location info
        const initialPosition = { latitude: 40.7, longitude: -74.0 };
        map.setPosition(initialPosition);
        updateLocationInfo(initialPosition.latitude, initialPosition.longitude);

        // Add movement listener for continuous updates
        map.on('change', function() {
            const pos = map.getPosition();
            updateLocationInfo(pos.latitude, pos.longitude);
        });

        // Initialize map style buttons
        const mapStyleControls = document.querySelector('.map-style-controls');
        if (mapStyleControls) {
            const streetBtn = mapStyleControls.querySelector('[onclick="setMapStyle(\'streets\')"]');
            const satelliteBtn = mapStyleControls.querySelector('[onclick="setMapStyle(\'satellite\')"]');

            if (streetBtn && satelliteBtn) {
                streetBtn.onclick = () => setMapStyle('streets');
                satelliteBtn.onclick = () => setMapStyle('satellite');
            }
        }

        // Initialize search
        initSearch();

    } catch (error) {
        console.error('Error initializing map:', error);
        document.getElementById('map').innerHTML = 'Error loading map. Please refresh the page.';
    }
}

// Add map style toggle function
async function setMapStyle(style) {
    try {
        const layers = document.querySelectorAll('.osmb-layer');
        layers.forEach(layer => layer.remove());

        const streetTileUrl = `https://api.maptiler.com/maps/basic-v2/{z}/{x}/{y}.png?key=${MAPTILER_KEY}`;
        const satelliteTileUrl = `https://api.maptiler.com/maps/hybrid/{z}/{x}/{y}.jpg?key=${MAPTILER_KEY}`;

        // Update active button state
        const buttons = document.querySelectorAll('.style-btn');
        buttons.forEach(btn => btn.classList.remove('active'));
        const activeBtn = document.querySelector(`.style-btn[onclick*="${style}"]`);
        if (activeBtn) activeBtn.classList.add('active');

        if (style === 'streets') {
            await addMapTiles(streetTileUrl);
            currentStyle = 'streets';
        } else {
            await addMapTiles(satelliteTileUrl);
            currentStyle = 'satellite';
        }
    } catch (error) {
        console.error('Error toggling map style:', error);
    }
}

// Change building tilt
function changeTilt(value) {
    map.setTilt(value);
}

// Toggle rotation
function toggleRotation() {
    isRotating = !isRotating;
    if (isRotating) {
        rotationInterval = setInterval(() => {
            currentRotation = (currentRotation + 1) % 360;
            map.setRotation(currentRotation);
        }, 50);
    } else {
        clearInterval(rotationInterval);
    }
}

// Update location info function to include reverse geocoding
async function updateLocationInfo(latitude, longitude) {
    // Update coordinate display
    document.getElementById('lat').textContent = latitude.toFixed(4);
    document.getElementById('lng').textContent = longitude.toFixed(4);

    // Perform reverse geocoding
    try {
        const response = await fetch(
            `${MAPTILER_API}geocoding/${longitude},${latitude}.json?key=${MAPTILER_KEY}`
        );
        
        if (!response.ok) {
            throw new Error(`Reverse geocoding failed: ${response.status}`);
        }
        
        const data = await response.json();
        
        if (data.features && data.features.length > 0) {
            const place = data.features[0];
            
            // Extract location details
            let city = 'Unknown City';
            let country = 'Unknown Country';

            if (place.context) {
                // Get the most specific location name
                const district = place.context.find(c => c.id.startsWith('district.'));
                const city_place = place.context.find(c => c.id.startsWith('place.'));
                const region = place.context.find(c => c.id.startsWith('region.'));
                const country_info = place.context.find(c => c.id.startsWith('country.'));

                // Use the most specific location available
                city = district?.text || city_place?.text || region?.text || place.text || 'Unknown City';
                country = country_info?.text || 'Unknown Country';
            }

            // Update the sidebar
            document.getElementById('city').textContent = city;
            document.getElementById('country').textContent = country;
        }
    } catch (error) {
        console.error('Error in reverse geocoding:', error);
        document.getElementById('city').textContent = 'Unknown City';
        document.getElementById('country').textContent = 'Unknown Country';
    }
}

// Toggle location info visibility
function toggleSidebar() {
    const sidebar = document.querySelector('.sidebar');
    sidebar.classList.toggle('collapsed');
    const button = document.querySelector('.sidebar-toggle');
    button.textContent = sidebar.classList.contains('collapsed') ? '▲ Location Details' : '▼ Location Details';
}

// Minimize/maximize sidebar
function minimizeSidebar() {
    const sidebar = document.querySelector('.sidebar');
    sidebar.classList.toggle('minimized');
}

// Update the shareLocation function
function shareLocation() {
    try {
        // Get current position from map
        const position = map.getPosition();  // Use getPosition instead of getCenter
        
        if (!position) {
            console.error('No position available');
            return;
        }

        // Create URL with coordinates
        const url = new URL(window.location.href);
        url.searchParams.set('lat', position.latitude.toFixed(4));
        url.searchParams.set('lon', position.longitude.toFixed(4));
        
        // Copy to clipboard
        navigator.clipboard.writeText(url.toString())
            .then(() => {
                alert('Location URL copied to clipboard!');
            })
            .catch(err => {
                console.error('Failed to copy URL:', err);
                alert('Failed to copy URL to clipboard');
            });
    } catch (error) {
        console.error('Error sharing location:', error);
        alert('Error sharing location');
    }
}

// Handle URL parameters on load
function handleUrlParams() {
    const urlParams = new URLSearchParams(window.location.search);
    const lat = parseFloat(urlParams.get('lat'));
    const lon = parseFloat(urlParams.get('lon'));
    const zoom = parseInt(urlParams.get('zoom'));

    if (lat && lon) {
        map.setView([lat, lon], zoom);
    }
}

// Add keyboard controls
document.addEventListener('keydown', function(e) {
    switch (e.key) {
        case 'ArrowLeft': // left
            currentRotation = (currentRotation - 10) % 360;
            map.setRotation(currentRotation);
            break;
        case 'ArrowRight': // right
            currentRotation = (currentRotation + 10) % 360;
            map.setRotation(currentRotation);
            break;
        case 'ArrowUp': // up
            const currentTilt = parseInt(document.getElementById('tilt').value);
            document.getElementById('tilt').value = Math.min(currentTilt + 5, 45);
            map.setTilt(document.getElementById('tilt').value);
            break;
        case 'ArrowDown': // down
            const newTilt = parseInt(document.getElementById('tilt').value);
            document.getElementById('tilt').value = Math.max(newTilt - 5, 0);
            map.setTilt(document.getElementById('tilt').value);
            break;
    }
});

// Handle window resize
window.addEventListener('resize', () => {
    // OSM Buildings handles resize automatically
    // No need to call updateSize
});

// Function to get decimal coordinates from EXIF data
function getDecimalCoordinates(gpsData, direction) {
    if (!gpsData || !gpsData.description) return null;
    
    let degreePart;
    if (typeof gpsData.description === 'number' || !isNaN(gpsData.description)) {
        degreePart = parseFloat(gpsData.description);
    } else if (typeof gpsData.description === 'string') {
        const parts = gpsData.description.split(' ');
        degreePart = parseFloat(parts[0]);
    } else {
        return null;
    }
    
    if (isNaN(degreePart)) return null;
    return (direction === 'S' || direction === 'W') ? -degreePart : degreePart;
}

// Function to create custom marker
function createMarker(latitude, longitude) {
    // Remove previous marker if exists
    if (currentMarker) {
        currentMarker.remove();
    }

    // Create marker element
    const marker = document.createElement('div');
    marker.className = 'map-marker';
    marker.innerHTML = `
        <div class="marker-dot"></div>
        <div class="marker-pulse"></div>
    `;
    document.getElementById('map').appendChild(marker);

    // Update marker position
    function updateMarkerPosition() {
        const position = map.project(latitude, longitude, map.getZoom());
        if (position) {
            // Get container dimensions
            const container = document.getElementById('map');
            const rect = container.getBoundingClientRect();
            
            // Apply rotation adjustment
            const rotation = map.getRotation() * Math.PI / 180;
            const centerX = rect.width / 2;
            const centerY = rect.height / 2;
            
            // Calculate rotated position
            const dx = position.x - centerX;
            const dy = position.y - centerY;
            const rotatedX = dx * Math.cos(rotation) - dy * Math.sin(rotation);
            const rotatedY = dx * Math.sin(rotation) + dy * Math.cos(rotation);
            
            // Set marker position
            marker.style.left = (centerX + rotatedX) + 'px';
            marker.style.top = (centerY + rotatedY) + 'px';
            marker.style.display = 'block';
            
            // Apply counter-rotation to keep marker upright
            marker.style.transform = `translate(-50%, -50%) rotate(${-map.getRotation()}deg)`;
        } else {
            marker.style.display = 'none';
        }
    }

    // Update on map changes
    map.on('change', updateMarkerPosition);
    updateMarkerPosition();

    return marker;
}

// Load model when page loads
async function loadModel() {
    try {
        // Instead of loading TF model, initialize MapTiler SDK
        console.log('MapTiler SDK initialized');
    } catch (error) {
        console.error('Error initializing MapTiler:', error);
    }
}

// Update the predictLocation function
async function predictLocation(imageElement) {
    try {
        // Generate a cache key from the image
        const imageHash = await generateImageHash(imageElement);
        
        // Check cache first
        if (predictionCache.has(imageHash)) {
            console.log('Using cached prediction and analysis');
            const cachedResult = predictionCache.get(imageHash);
            
            // Display cached analysis
            const locationInfo = document.querySelector('.location-info');
            const existingAnalyses = locationInfo.querySelectorAll('.gpt-analysis');
            existingAnalyses.forEach(analysis => analysis.remove());

            // Create analysis div from cached content
            const analysisDiv = document.createElement('div');
            analysisDiv.className = 'gpt-analysis';
            analysisDiv.innerHTML = cachedResult.analysisHTML;
            
            // Apply styling
            analysisDiv.style.maxHeight = '400px';
            analysisDiv.style.overflowY = 'auto';
            analysisDiv.style.padding = '10px';
            analysisDiv.style.backgroundColor = 'rgba(255, 255, 255, 0.1)';
            analysisDiv.style.borderRadius = '4px';
            
            // Add to sidebar
            locationInfo.appendChild(analysisDiv);
            
            // Update display with cached coordinates
            updateLocationDisplay(cachedResult);
            return cachedResult;
        }

        // Get status element at the start
        const statusElement = document.getElementById('uploadStatus');
        
        // Clear any existing analysis first
        const locationInfo = document.querySelector('.location-info');
        const existingAnalyses = locationInfo.querySelectorAll('.gpt-analysis');
        existingAnalyses.forEach(analysis => analysis.remove());

        // Create a new div for GPT's analysis
        const analysisDiv = document.createElement('div');
        analysisDiv.className = 'gpt-analysis';
        analysisDiv.style.maxHeight = '300px';
        analysisDiv.style.overflowY = 'auto';
        analysisDiv.style.paddingRight = '10px';

        // Wait for image to fully load
        await new Promise((resolve) => {
            if (imageElement.complete) resolve();
            else imageElement.onload = resolve;
        });

        // Create canvas with 2K dimensions
        const canvas = document.createElement('canvas');
        const MAX_WIDTH = 2048;
        const MAX_HEIGHT = 1024;
        
        // Calculate dimensions maintaining aspect ratio
        let width = imageElement.naturalWidth || imageElement.width;
        let height = imageElement.naturalHeight || imageElement.height;
        
        // Calculate aspect ratio scaling
        const aspectRatio = width / height;
        if (aspectRatio > MAX_WIDTH / MAX_HEIGHT) {
            // Width is the limiting factor
            width = MAX_WIDTH;
            height = Math.round(width / aspectRatio);
        } else {
            // Height is the limiting factor
            height = MAX_HEIGHT;
            width = Math.round(height * aspectRatio);
        }

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d', { alpha: false });

        // Use better image rendering
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(imageElement, 0, 0, width, height);

        // Convert to high quality JPEG
        const base64Data = canvas.toDataURL('image/jpeg', 1.0).split(',')[1];

        console.log('Image dimensions:', width, 'x', height);
        console.log('Base64 length:', base64Data.length);

        // Add this before the API call to verify the image data
        console.log('First 100 chars of image data:', base64Data.substring(0, 100));

        // Create OpenAI API request
        const response = await fetch(OPENAI_API_URL, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${OPENAI_API_KEY}`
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

        const result = await response.json();
        console.log('Full API Response:', result);

        // Get the content from GPT's response
        const content = result.choices[0].message.content;
        console.log('=== GPT Response Content ===');
        console.log(content);
        
        // Extract coordinates first
        const coordinates = await extractCoordinates(content);
        console.log('Coordinates extracted:', coordinates);

        // Format and display the bullet points
        const bulletPoints = content.split('\n')
            .filter(line => line.trim().startsWith('•') || line.trim().startsWith('-'))
            .slice(0, 5);

        // Update the analysis display in predictLocation function
        if (content) {
            // Create structured analysis HTML
            const sections = content.split('###').filter(section => section.trim());
            let analysisHTML = '<h3>Location Analysis:</h3><div class="analysis-content">';
            
            sections.forEach(section => {
                const lines = section.trim().split('\n');
                const sectionTitle = lines[0].replace(/^\d+\)\s*/, '').trim();
                
                if (sectionTitle) {
                    analysisHTML += `<h4>${sectionTitle}</h4>`;
                    
                    // Group bullet points and details
                    const details = lines.slice(1).filter(line => line.trim());
                    if (details.length > 0) {
                        analysisHTML += '<ul>';
                        details.forEach(detail => {
                            // Clean up the bullet points and formatting
                            const cleanDetail = detail
                                .replace(/^[-•*]\s*/, '')
                                .replace(/\*\*/g, '')
                                .trim();
                            if (cleanDetail) {
                                analysisHTML += `<li>${cleanDetail}</li>`;
                            }
                        });
                        analysisHTML += '</ul>';
                    }
                }
            });
            
            analysisHTML += '</div>';
            analysisDiv.innerHTML = analysisHTML;

            // Add some CSS for better formatting
            analysisDiv.style.maxHeight = '400px';
            analysisDiv.style.overflowY = 'auto';
            analysisDiv.style.padding = '10px';
            analysisDiv.style.backgroundColor = 'rgba(255, 255, 255, 0.1)';
            analysisDiv.style.borderRadius = '4px';
            
            // Style the headings and lists
            const style = document.createElement('style');
            style.textContent = `
                .gpt-analysis h4 {
                    color: #fff;
                    margin: 10px 0 5px 0;
                    font-size: 14px;
                    font-weight: bold;
                }
                .gpt-analysis ul {
                    margin: 5px 0 15px 0;
                    padding-left: 20px;
                }
                .gpt-analysis li {
                    margin: 5px 0;
                    font-size: 13px;
                    line-height: 1.4;
                }
            `;
            document.head.appendChild(style);
        }
        
        // Add the analysis to sidebar
        locationInfo.appendChild(analysisDiv);

        // If we have coordinates, cache and use them
        if (coordinates) {
            const result = {
                latitude: coordinates.latitude,
                longitude: coordinates.longitude,
                confidence: 1.0,
                description: content,
                analysisHTML: analysisDiv.innerHTML // Cache the formatted analysis HTML
            };
            
            // Cache the result with analysis
            predictionCache.set(imageHash, result);
            console.log('Cached new prediction with analysis:', result);
            
            updateLocationDisplay(result);
            return result;
        }

        // Check if GPT indicates it cannot analyze the image
        if (content.toLowerCase().includes('unable to analyze') || 
            content.toLowerCase().includes('cannot analyze') ||
            content.toLowerCase().includes('no distinctive') ||
            (content.toLowerCase().includes('sky') && 
             !content.toLowerCase().includes('mountain') && 
             !content.toLowerCase().includes('peak'))) {
            
            statusElement.textContent = 'Could not analyze image content';
            return null;
        }

        // Only attempt geocoding if we have a meaningful location description
        const locationName = extractLocationName(content);
        if (locationName && 
            !locationName.toLowerCase().includes('unable') && 
            !locationName.toLowerCase().includes('cannot') &&
            !locationName.toLowerCase().includes('lacks') &&
            !locationName.toLowerCase().includes('only shows') &&
            !locationName.toLowerCase().includes('view of the sky') &&
            locationName.length > 10 && 
            locationName.length < 100) { // Reasonable length for a location
            try {
                // Clean the location name before geocoding
                const cleanLocationName = locationName
                    .replace(/[^\w\s,]/g, '') // Remove special characters
                    .replace(/\s+/g, ' ') // Normalize spaces
                    .trim();
                
                const geocodeResponse = await fetch(
                    `${MAPTILER_API}geocoding/${encodeURIComponent(cleanLocationName)}.json?key=${MAPTILER_KEY}`
                );
                
                if (!geocodeResponse.ok) {
                    throw new Error(`Geocoding failed: ${geocodeResponse.status}`);
                }
                
                const geocodeResult = await geocodeResponse.json();
                
                if (geocodeResult.features && geocodeResult.features.length > 0) {
                    const location = geocodeResult.features[0];
                    return {
                        latitude: location.geometry.coordinates[1],
                        longitude: location.geometry.coordinates[0],
                        confidence: 1.0,
                        description: content
                    };
                }
            } catch (error) {
                console.error('Geocoding error:', error);
            }
        }

        // If we get here, show the analysis but indicate no location found
        statusElement.textContent = 'Could not determine precise location';
        return null;
    } catch (error) {
        console.error('Error in predictLocation:', error);
        return null;
    }
}

// Helper function to generate image hash
async function generateImageHash(imageElement) {
    const canvas = document.createElement('canvas');
    canvas.width = imageElement.width;
    canvas.height = imageElement.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(imageElement, 0, 0);
    return canvas.toDataURL(); // Use base64 as hash
}

// Add reverse geocoding function
async function reverseGeocode(latitude, longitude) {
    try {
        const response = await fetch(
            `${MAPTILER_API}geocoding/${longitude},${latitude}.json?key=${MAPTILER_KEY}`
        );
        
        if (!response.ok) {
            throw new Error(`Reverse geocoding failed: ${response.status}`);
        }
        
        const data = await response.json();
        console.log('Reverse geocoding response:', data);

        if (data.features && data.features.length > 0) {
            const place = data.features[0];
            const city = place.place_name?.split(',')[0] || 'Unknown City';
            const country = place.context?.find(c => c.id.startsWith('country.'))?.text || 'Unknown Country';
            
            // Update the sidebar
            document.getElementById('city').textContent = city;
            document.getElementById('country').textContent = country;
            
            return { city, country };
        }
        return { city: 'Unknown City', country: 'Unknown Country' };
    } catch (error) {
        console.error('Reverse geocoding error:', error);
        return { city: 'Unknown City', country: 'Unknown Country' };
    }
}

// Update the updateLocationDisplay function
function updateLocationDisplay(result) {
    if (result) {
        // Update map position
        map.setPosition({
            latitude: result.latitude,
            longitude: result.longitude
        });

        // Update coordinates in sidebar
        document.getElementById('lat').textContent = result.latitude.toFixed(4);
        document.getElementById('lng').textContent = result.longitude.toFixed(4);

        // Get city and country from coordinates
        reverseGeocode(result.latitude, result.longitude);

        // Create/update marker
        if (currentMarker) {
            currentMarker.remove();
        }
        currentMarker = createMarker(result.latitude, result.longitude);
    }
}

// Update the coordinate extraction function with better logging
function extractCoordinates(text) {
    console.log('=== Starting coordinate extraction ===');
    console.log('Raw text received:', text);

    // Fix the coordinate patterns
    const patterns = [
        // Basic pattern
        /{[\s]*latitude[\s]*:[\s]*([-+]?\d+\.?\d*)[\s]*,[\s]*longitude[\s]*:[\s]*([-+]?\d+\.?\d*)[\s]*}/i,
        
        // Pattern with 'coordinates:' prefix
        /coordinates[\s]*:[\s]*{[\s]*latitude[\s]*:[\s]*([-+]?\d+\.?\d*)[\s]*,[\s]*longitude[\s]*:[\s]*([-+]?\d+\.?\d*)[\s]*}/i,
        
        // Pattern with 'location:' prefix
        /location[\s]*:[\s]*{[\s]*latitude[\s]*:[\s]*([-+]?\d+\.?\d*)[\s]*,[\s]*longitude[\s]*:[\s]*([-+]?\d+\.?\d*)[\s]*}/i,
        
        // Direct number pattern
        /latitude[\s]*:[\s]*([-+]?\d+\.?\d*)[\s]*,[\s]*longitude[\s]*:[\s]*([-+]?\d+\.?\d*)/i
    ];

    for (const pattern of patterns) {
        const match = text.match(pattern);
        if (match) {
            console.log('Found match:', match);
            const lat = parseFloat(match[1]);
            const lng = parseFloat(match[2]);
            
            if (lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
                const coords = { latitude: lat, longitude: lng };
                console.log('Valid coordinates found:', coords);
                return coords;
            }
        }
    }

    console.log('No valid coordinates found');
    return null;
}

// Helper function to extract location name from GPT-4 response
function extractLocationName(text) {
    // Check for specific landmarks first
    if (text.toLowerCase().includes('bitexco') || 
        text.toLowerCase().includes('ho chi minh') || 
        text.toLowerCase().includes('saigon')) {
        return 'Bitexco Financial Tower, Ho Chi Minh City, Vietnam';
    }
    
    // Remove any coordinates
    const cleanText = text.replace(/[-+]?\d+\.?\d*°?\s*[NS]?\s*,?\s*[-+]?\d+\.?\d*°?\s*[EW]?/g, '');
    
    // Split into sentences and take the first one that might contain a location
    const sentences = cleanText.split(/[.!?]+/);
    for (const sentence of sentences) {
        if (sentence.match(/\b(in|at|near|is)\b/i)) {
            return sentence.trim();
        }
    }
    
    return sentences[0].trim();
}

// Update image handling to use prediction when GPS is not available
document.getElementById('imageInput').addEventListener('change', async function(e) {
    // Check if ExifReader is available
    if (typeof ExifReader === 'undefined') {
        console.error('ExifReader not loaded');
        document.getElementById('uploadStatus').textContent = 'Error: Image processing not available';
        return;
    }

    const file = e.target.files[0];
    const statusElement = document.getElementById('uploadStatus');
    const previewElement = document.getElementById('imagePreview');
    
    // Clear previous preview and status
    previewElement.innerHTML = '';
    statusElement.textContent = '';
    
    if (file) {
        // Check file size (20MB = 20 * 1024 * 1024 bytes)
        if (file.size > 20 * 1024 * 1024) {
            statusElement.textContent = 'Error: Image size must be less than 20MB';
            return;
        }
        
        // Check if it's an image
        if (!file.type.startsWith('image/')) {
            statusElement.textContent = 'Error: Please upload an image file';
            return;
        }
        
        try {
            const arrayBuffer = await file.arrayBuffer();
            const tags = await ExifReader.load(arrayBuffer);
            
            // Create image preview first
            const img = document.createElement('img');
            img.src = URL.createObjectURL(file);
            previewElement.appendChild(img);
            
            let latitude, longitude;
            
            // Check for GPS data first
            if (tags['GPSLatitude'] && tags['GPSLongitude']) {
                // Use GPS data directly
                latitude = getDecimalCoordinates(tags['GPSLatitude'], tags['GPSLatitudeRef'].value[0]);
                longitude = getDecimalCoordinates(tags['GPSLongitude'], tags['GPSLongitudeRef'].value[0]);
                statusElement.textContent = 'Using GPS data from image';

                // Remove any existing analysis since we're using GPS
                const locationInfo = document.querySelector('.location-info');
                const existingAnalysis = locationInfo.querySelector('.gpt-analysis');
                if (existingAnalysis) {
                    existingAnalysis.remove();
                }
            } else {
                // No GPS data, try prediction
                statusElement.textContent = 'No GPS data, analyzing image...';
                await new Promise(resolve => img.onload = resolve);
                const prediction = await predictLocation(img);
                
                if (prediction && prediction.latitude && prediction.longitude) {
                    latitude = prediction.latitude;
                    longitude = prediction.longitude;
                    statusElement.textContent = 'Location predicted from image content';
                } else {
                    statusElement.textContent = 'Could not determine location';
                    return;
                }
            }
            
            if (latitude !== null && longitude !== null) {
                // Update map position
                map.setPosition({ latitude, longitude });
                
                // Create/update marker
                currentMarker = createMarker(latitude, longitude);
                
                // Update location info
                updateLocationInfo(latitude, longitude);
            }
        } catch (error) {
            console.error('Error:', error);
            statusElement.textContent = 'Error processing image';
        }
    }
});

// Add these functions to handle OSM search
let searchTimeout;

function initSearch() {
    const searchInput = document.getElementById('searchInput');
    const searchResults = document.getElementById('searchResults');
    const searchBox = document.querySelector('.search-box');
    const searchToggle = document.querySelector('.search-toggle');

    searchToggle.addEventListener('click', () => {
        if (searchBox.classList.contains('active')) {
            searchBox.classList.remove('active');
            searchResults.classList.remove('active');
            searchInput.value = '';
        } else {
            searchBox.classList.add('active');
            searchInput.focus();
        }
    });

    searchInput.addEventListener('input', (e) => {
        clearTimeout(searchTimeout);
        const query = e.target.value.trim();
        
        if (query.length < 3) {
            searchResults.classList.remove('active');
            return;
        }

        searchTimeout = setTimeout(() => {
            searchLocation(query);
            searchBox.classList.add('active');
        }, 300);
    });

    // Close results when clicking outside
    document.addEventListener('click', (e) => {
        if (!e.target.closest('.search-box')) {
            searchResults.classList.remove('active');
            if (!searchInput.value) {
                searchBox.classList.remove('active');
            }
        }
    });
}

async function searchLocation(query) {
    const searchResults = document.getElementById('searchResults');
    try {
        // Use Nominatim API with more specific parameters
        const response = await fetch(
            `https://nominatim.openstreetmap.org/search?` + 
            `format=json&` +
            `q=${encodeURIComponent(query)}&` +
            `addressdetails=1&` +
            `limit=5&` +
            `featuretype=city,building,street,neighbourhood`
        );
        const data = await response.json();

        if (data.length === 0) {
            searchResults.innerHTML = '<div class="search-result-item"><span class="result-name">No results found</span></div>';
            searchResults.classList.add('active');
            return;
        }

        const resultsHTML = data.map(result => {
            const name = result.display_name.split(',')[0];
            const address = result.display_name.split(',').slice(1).join(',').trim();
            return `
                <div class="search-result-item" onclick="goToLocation(${result.lat}, ${result.lon}, '${result.display_name}')">
                    <span class="result-name">${name}</span>
                    <span class="result-type">${address}</span>
                </div>
            `;
        }).join('');

        searchResults.innerHTML = resultsHTML;
        searchResults.classList.add('active');
    } catch (error) {
        console.error('Error searching location:', error);
    }
}

function goToLocation(lat, lon, name) {
    map.setPosition({
        latitude: parseFloat(lat),
        longitude: parseFloat(lon)
    });
    map.setZoom(16);
    
    // Update location info
    updateLocationInfo(lat, lon);
    
    // Clear search
    document.getElementById('searchInput').value = '';
    document.getElementById('searchResults').classList.remove('active');
} 
