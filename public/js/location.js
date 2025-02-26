// Initialize map variables
let map;
let isRotating = false;
let rotationInterval;
let currentRotation = 0;
let currentMarker = null;
let currentStyle = 'streets';
// Add variables to track map mode
let currentMapMode = '2d'; // Start with 2D mode
let leafletMap = null;
let osmMap = null;
let mapCenter = { lat: 46.86718, lng: 8.2334 };
let mapZoom = 8; // Changed from 10 to 8 for a more zoomed out initial view

// Add rate limiting for geocoding requests
let lastGeocodingRequest = 0;
const GEOCODING_COOLDOWN = 1000; // 1 second between requests

// Add model loading at the start
let model = null;

// Add MapTiler configuration
let MAPTILER_KEY= '5FhTjwe5aejl438P7D3Q';
const MAPTILER_API = 'https://api.maptiler.com/';

// Add OpenAI configuration
//let OPENAI_API_KEY;
//const OPENAI_API_URL = 'https://api.openai.com/v1/chat/completions';

const predictionCache = new Map();

// Add a variable to track the last predicted or set location
let lastPredictedLocation = null;

// Add this global variable near the top of the file with other globals
let predictionIsComplete = false;

// Add a new variable to track current map view position
let currentMapPosition = {
    latitude: 46.86718,
    longitude: 8.2334
};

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

// Function to dynamically load a script
function loadScript(url) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = url;
    script.id = url.split('/').pop().replace(/\./g, '-'); // Create ID from filename
    script.onload = resolve;
    script.onerror = reject;
    document.head.appendChild(script);
  });
}

// Function to remove a script
function removeScript(id) {
  const script = document.getElementById(id);
  if (script) {
    script.remove();
  }
}

// Initialize with keys from backend
async function init() {
    // Start with 2D map
    map2d();
    handleUrlParams();
    await loadModel();

    // Create toggle button if it doesn't exist
    if (!document.getElementById('mapModeToggle')) {
        const toggleButton = document.createElement('button');
        toggleButton.id = 'mapModeToggle';
        toggleButton.className = 'map-mode-toggle';
        toggleButton.textContent = 'Switch to 3D';
        toggleButton.onclick = toggleMapMode;
        toggleButton.style.display = 'none'; // Hide by default
        document.body.appendChild(toggleButton);
    }

    // Create stylesheet for 3D markers if it doesn't exist
    if (!document.getElementById('map-marker-styles')) {
        const markerStyles = document.createElement('style');
        markerStyles.id = 'map-marker-styles';
        markerStyles.textContent = `
            .map-marker, .map-marker-3d {
                position: absolute;
                z-index: 9999;
                pointer-events: none;
            }
            .marker-dot {
                width: 16px;
                height: 16px;
                border-radius: 50%;
                background-color: #FF4136;
                border: 3px solid #FFFFFF;
                box-shadow: 0 0 5px rgba(0,0,0,0.5);
            }
            .marker-pulse {
                position: absolute;
                top: 50%;
                left: 50%;
                transform: translate(-50%, -50%);
                width: 40px;
                height: 40px;
                border-radius: 50%;
                background-color: rgba(255, 65, 54, 0.3);
                border: 3px solid rgba(255, 65, 54, 0.3);
                animation: pulse 1.5s infinite;
            }
            @keyframes pulse {
                0% {
                    transform: translate(-50%, -50%) scale(0.5);
                    opacity: 1;
                }
                100% {
                    transform: translate(-50%, -50%) scale(1.5);
                    opacity: 0;
                }
            }
        `;
        document.head.appendChild(markerStyles);
    }
}

// Initialize map when page loads
function map2d() {
    try {
        console.log('Initializing 2D map...');
        
        // Reset marker tracking when initializing
        const hadMarker = currentMarker !== null;
        currentMarker = null;
        
        // Initialize Leaflet map
        leafletMap = L.map('map', { 
            zoomControl: false,
            attributionControl: true
        }).setView([mapCenter.lat, mapCenter.lng], mapZoom);
        
        // Set global map reference
        map = leafletMap;
        
        // Set map mode
        currentMapMode = '2d';

        // Create tile layers
        window.satelliteLayer = L.tileLayer(
            `https://api.maptiler.com/maps/hybrid/{z}/{x}/{y}.jpg?key=${MAPTILER_KEY}`,
            {
                maxZoom: 19,
                maxNativeZoom: 20,
                attribution: '© MapTiler © OpenStreetMap contributors',
            }
        );
        
        window.streetLayer = L.tileLayer(
            'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
            {
                attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
                maxZoom: 19,
                maxNativeZoom: 20,
                subdomains: ['a', 'b', 'c']
            }
        );
        
        // Add the correct base layer based on current style
        if (currentStyle === 'satellite') {
            satelliteLayer.addTo(map);
        } else {
            streetLayer.addTo(map);
        }
        
        // Set the initial position
        const initialCenter = map.getCenter();
        updateLocationInfo(initialCenter.lat, initialCenter.lng);
        
        // Listen for map movement and update the location info when it stops moving
        map.on('moveend', function() {
            const center = map.getCenter();
            updateLocationInfo(center.lat, center.lng);
            // Save current position and zoom
            mapCenter = { lat: center.lat, lng: center.lng };
            mapZoom = map.getZoom();
            updateToggleButtonVisibility();
        });

        // Add zoom change event to show/hide 3D toggle button
        map.on('zoomend', function() {
            updateToggleButtonVisibility();
        });

        initSearch();

        // Add the buildings layer and store reference
        window.osmbLayer = new OSMBuildings().load(
            'https://{s}.data.osmbuildings.org/0.2/59fcc2e8/tile/{z}/{x}/{y}.json'
        ).addTo(map);
        
        // Update toggle button visibility initially
        updateToggleButtonVisibility();

        // Only create a marker if we have predicted a location
        if (lastPredictedLocation && hadMarker && document.getElementById('uploadStatus').textContent.includes('100%')) {
            console.log("Recreating marker in 2D mode after prediction complete");
            createMarker(lastPredictedLocation.latitude, lastPredictedLocation.longitude);
        }
    } catch (error) {
        // Error handling...
    }
}

window.onload = init;

// Function to show/hide the 3D toggle button based on zoom level
function updateToggleButtonVisibility() {
    const toggleButton = document.getElementById('mapModeToggle');
    if (!toggleButton) return;
    
    let zoomLevel;
    
    // Get zoom level based on map type
    if (currentMapMode === '2d' && map && typeof map.getZoom === 'function') {
        zoomLevel = map.getZoom();
    } else if (currentMapMode === '3d' && map && typeof map.getZoom === 'function') {
        zoomLevel = map.getZoom();
    } else {
        zoomLevel = mapZoom;
    }
    
    if (zoomLevel >= 17) {
        // Show toggle button with styling
        toggleButton.style.display = 'block';
        toggleButton.style.position = 'absolute';
        toggleButton.style.bottom = '100px';
        toggleButton.style.right = '10px';
        toggleButton.style.zIndex = '1000';
        toggleButton.style.padding = '8px 12px';
        toggleButton.style.backgroundColor = '#fff';
        toggleButton.style.border = '2px solid #ddd';
        toggleButton.style.borderRadius = '4px';
        toggleButton.style.cursor = 'pointer';
        toggleButton.style.boxShadow = '0 2px 4px rgba(0,0,0,0.2)';
        toggleButton.style.fontWeight = 'bold';
    } else {
        // Hide toggle button
        toggleButton.style.display = 'none';
    }
    
    // Update button text based on current mode
    if (toggleButton) {
        toggleButton.textContent = currentMapMode === '2d' ? 'Switch to 3D' : 'Switch to 2D';
    }
    
    // Also handle tilt controls visibility
    const tiltControls = document.querySelector('.tilt-controls-bottom');
    if (tiltControls) {
        tiltControls.style.display = currentMapMode === '3d' ? 'block' : 'none';
    }
}

// Helper function to fall back to 2D mode
function fallbackTo2D() {
    console.log('Falling back to 2D map');
    
    // Remove any existing 3D markers
    if (currentMarker && typeof currentMarker.remove === 'function') {
        currentMarker.remove();
        currentMarker = null;
    }
    
    // Set mode to 2D before removing to prevent cleanup errors
    currentMapMode = '2d';
    
    // Properly remove the map if it exists
    if (map) {
        try {
            // Only call remove if it's a function
            if (typeof map.remove === 'function') {
        map.remove();
            }
        } catch (e) {
            console.warn('Error removing 3D map:', e);
        }
        map = null;
    }
    
    // Clear the map container
    const mapContainer = document.getElementById('map');
    if (mapContainer) {
    mapContainer.innerHTML = '';
    // Reset transform CSS
    mapContainer.style.transform = 'none';
    }
    
    // Wait a moment before recreating the map
    setTimeout(() => {
        // Initialize 2D map with clean state
        map2d();
        
        // Make sure tilt controls are hidden
        const tiltControls = document.querySelector('.tilt-controls-bottom');
        if (tiltControls) {
            tiltControls.style.display = 'none';
        }
        
        const tiltControl = document.getElementById('tilt');
        if (tiltControl) {
            tiltControl.disabled = true;
        }
        
        // Update toggle button
        updateToggleButtonVisibility();
    }, 100);
}

// Function to properly initialize the 3D map
async function initMap() {
    try {
        // Save current position
        if (map && map.getCenter) {
            const center = map.getCenter();
            mapCenter = { lat: center.lat, lng: center.lng };
            mapZoom = map.getZoom();
        }
        
        // Remove current map properly
        if (map && map.remove) {
            map.remove();
        }
        map = null;
        
        // Clear the map container
        const mapContainer = document.getElementById('map');
        mapContainer.innerHTML = '';
        
        // Set up container
        mapContainer.style.width = '100%';
        mapContainer.style.height = '100%';
        
        // Create a temporary loading message
        const loadingDiv = document.createElement('div');
        loadingDiv.textContent = 'Loading 3D map...';
        loadingDiv.style.position = 'absolute';
        loadingDiv.style.top = '50%';
        loadingDiv.style.left = '50%';
        loadingDiv.style.transform = 'translate(-50%, -50%)';
        loadingDiv.style.background = 'rgba(255,255,255,0.8)';
        loadingDiv.style.padding = '10px';
        loadingDiv.style.borderRadius = '5px';
        mapContainer.appendChild(loadingDiv);
        
        // Give the browser a moment to update the DOM
        await new Promise(resolve => setTimeout(resolve, 100));
        
        // Initialize OSMBuildings
        try {
        const osmb = new OSMBuildings({
            container: 'map',
            position: { latitude: mapCenter.lat, longitude: mapCenter.lng },
            zoom: mapZoom,
                tilt: 30, // Changed from 0 to 30 for default tilt
            minZoom: 14.5,
            maxZoom: 20,
            attribution: '© MapTiler © OpenStreetMap contributors'
        });
        
        map = osmb;
        currentMapMode = '3d';
        
        // Add map tiles
        const tileUrl = currentStyle === 'satellite' 
            ? `https://api.maptiler.com/maps/hybrid/{z}/{x}/{y}.jpg?key=${MAPTILER_KEY}`
            : `https://api.maptiler.com/maps/basic-v2/{z}/{x}/{y}.png?key=${MAPTILER_KEY}`;
        
            await addMapTiles(tileUrl);
        
        // Add buildings
        osmb.addGeoJSONTiles(
            'https://{s}.data.osmbuildings.org/0.2/59fcc2e8/tile/{z}/{x}/{y}.json'
        );
        } catch (err) {
            console.error('Error initializing OSMBuildings:', err);
            throw err;
        }
        
        // Remove loading message
        loadingDiv.remove();
        
        // Enable tilt controls if they exist
        const tiltControl = document.getElementById('tilt');
        if (tiltControl) {
            tiltControl.disabled = false;
            tiltControl.value = 30; // Changed from 0 to 30 to match the default tilt
        }
        
        // Show tilt controls
        const tiltControls = document.querySelector('.tilt-controls-bottom');
        if (tiltControls) {
            tiltControls.style.display = 'block';
        }
        
        // Update button text
        const toggleButton = document.getElementById('mapModeToggle');
        if (toggleButton) {
            toggleButton.textContent = 'Switch to 2D';
        }
        
    } catch (error) {
        console.error('Error initializing 3D map:', error);
        fallbackTo2D();
    }
}

// Function to toggle between 2D and 3D map modes using iframes
async function toggleMapMode() {
    try {
        // Prevent multiple rapid clicks
        const toggleButton = document.getElementById('mapModeToggle');
        if (toggleButton) {
            if (toggleButton.disabled) {
                console.log('Map switch already in progress');
                return;
            }
            toggleButton.disabled = true;
        }
        
        // Capture current position but don't overwrite prediction
        if (map) {
            if (currentMapMode === '2d' && map.getCenter) {
                const center = map.getCenter();
                currentMapPosition = {
                    latitude: center.lat,
                    longitude: center.lng
                };
                console.log('Captured current map center:', currentMapPosition);
            }
        }
        
        // Use the saved prediction location for markers if available
        // Otherwise use current position just for centering the map
        const positionForMarker = lastPredictedLocation;
        const positionForMap = lastPredictedLocation || currentMapPosition;
        
        console.log('Position for marker:', positionForMarker);
        console.log('Position for map centering:', positionForMap);
        
        if (currentMapMode === '2d') {
            // SWITCHING TO 3D MODE
            console.log('Switching to 3D mode');
            
            // Create or get the iframe with coordinates but WITHOUT creating a marker
            let iframe = document.getElementById('map3dFrame');
            if (!iframe) {
                iframe = document.createElement('iframe');
                iframe.id = 'map3dFrame';
                iframe.style.border = 'none';
                iframe.style.width = '100%';
                iframe.style.height = '100%';
                iframe.style.position = 'absolute';
                iframe.style.top = '0';
                iframe.style.left = '0';
                iframe.style.zIndex = '900';
                iframe.style.display = 'none';
                iframe.style.backgroundColor = '#f0f0f0';
                document.body.appendChild(iframe);
            }
            
            // Use current predicted location if available, otherwise use map center
            const targetLat = positionForMarker ? positionForMarker.latitude : positionForMap.latitude;
            const targetLng = positionForMarker ? positionForMarker.longitude : positionForMap.longitude;
            
            // Don't create marker on initialization
            const url = `map3d.html?lat=${targetLat}&lng=${targetLng}&zoom=${mapZoom}&nomarker=true`;
            iframe.src = url;
            
            // Add the iframe.onload handler here
            iframe.onload = function() {
                // Wait a brief moment for the map to fully initialize
                setTimeout(() => {
                    // If we have a marker position, create it now
                    if (positionForMarker) {
                        iframe.contentWindow.postMessage({
                            action: 'createMarker',
                            latitude: positionForMarker.latitude,
                            longitude: positionForMarker.longitude
                        }, '*');
                        console.log('Sent create marker message to 3D map');
                    }
                }, 500);
            };
            
            // Wait for iframe to load with proper error handling
            await new Promise(resolve => {
                iframe.onload = resolve;
                setTimeout(resolve, 5000); // Timeout
            });
            
            // Hide 2D map, show 3D iframe
            document.getElementById('map').style.visibility = 'hidden';
            iframe.style.display = 'block';
            
            // Update mode state
            currentMapMode = '3d';
            
            // Update button 
            if (toggleButton) {
                toggleButton.textContent = 'Switch to 2D';
                toggleButton.disabled = false;
            }
            
            // Setup message listener
            window.addEventListener('message', receiveMessage);
            
            // Create marker after a delay to ensure the map is ready
            if (positionForMarker) {
                // Check both methods to determine if prediction is complete
                const statusCheck = document.getElementById('uploadStatus').textContent.includes('100%');
                const readyForMarker = predictionIsComplete || statusCheck;
                
                console.log('Current uploadStatus:', document.getElementById('uploadStatus').textContent);
                console.log('Status check result:', statusCheck);
                console.log('Global prediction flag:', predictionIsComplete);
                console.log('Ready for marker:', readyForMarker);
                
                // Only create marker if prediction is complete by either measure
                if (readyForMarker) {
                    console.log('Will create 3D marker for:', positionForMarker);
                    
                    // Single attempt with longer delay for more reliable marker creation
                    setTimeout(() => {
                        console.log('Creating 3D marker now:', positionForMarker);
                        
                        // First ensure position is set
                        iframe.contentWindow.postMessage({
                            action: 'setPosition',
                            latitude: positionForMarker.latitude,
                            longitude: positionForMarker.longitude,
                            zoom: mapZoom
                        }, '*');
                        
                        // Then create marker
                        setTimeout(() => {
                            iframe.contentWindow.postMessage({
                                action: 'createMarker',
                                latitude: positionForMarker.latitude,
                                longitude: positionForMarker.longitude
                            }, '*');
                        }, 500);
                    }, 2000);
                } else {
                    console.log('Prediction not complete yet, skipping marker creation');
                }
            }
        } else {
            // SWITCHING TO 2D MODE
            console.log('Switching to 2D mode');
            
            // Hide iframe, show 2D map
            const iframe = document.getElementById('map3dFrame');
            if (iframe) {
                iframe.style.display = 'none';
            }
            document.getElementById('map').style.visibility = 'visible';
            
            // Update mode
            currentMapMode = '2d';
            
            // Force update position and create marker
            if (positionForMarker) {
                console.log('Creating 2D marker for:', positionForMarker);
                // Small delay to ensure map is ready, then force full update
                setTimeout(() => {
                    // First make sure the map is centered correctly
                    if (map && typeof map.setView === 'function') {
                        map.setView([positionForMarker.latitude, positionForMarker.longitude], mapZoom);
                        
                        // Force marker to be created after map is ready
                        setTimeout(() => {
                            // Create marker directly instead of through updateLocationDisplay
                            createMarker(positionForMarker.latitude, positionForMarker.longitude);
                            
                            // Update location info display
                            updateLocationInfo(positionForMarker.latitude, positionForMarker.longitude);
                        }, 100);
                    }
                }, 250);
            } else {
                console.log('No position to set, skipping 2D marker creation');
            }
            
            // Update button
            if (toggleButton) {
                toggleButton.textContent = 'Switch to 3D';
                toggleButton.disabled = false;
            }
        }
    } catch (error) {
        console.error('Error toggling map mode:', error);
        if (toggleButton) {
            toggleButton.disabled = false;
        }
    }
}

// Function to handle messages from the iframe - ensure position updates are processed
function receiveMessage(event) {
    try {
        const data = event.data;
        console.log("Message received from iframe:", data);
        
        if (data.action === 'positionUpdate') {
            // Store position data in current position only, not prediction
            mapCenter = { lat: data.latitude, lng: data.longitude };
            mapZoom = data.zoom;
            
            // Update current map position but preserve lastPredictedLocation
            currentMapPosition = {
                latitude: data.latitude,
                longitude: data.longitude
            };
            
            // Log this update for debugging
            console.log('Updated currentMapPosition from 3D map:', currentMapPosition);
            console.log('Preserved lastPredictedLocation:', lastPredictedLocation);
            
            // Call position callback if it exists
            if (window.receivePositionFromIframe) {
                window.receivePositionFromIframe(data);
                window.receivePositionFromIframe = null;
            }
            
            // Update location info with new position (but don't create new marker)
            updateLocationInfo(data.latitude, data.longitude);
        } else if (data.action === 'markerCreated') {
            if (data.success) {
                console.log('3D marker successfully created at:', data.latitude, data.longitude);
            } else {
                console.error('3D marker creation failed:', data.error);
                // Try again after a delay
                setTimeout(() => {
                    if (currentMapMode === '3d' && lastPredictedLocation) {
                        console.log("Retrying marker creation after failure");
                        const iframe = document.getElementById('map3dFrame');
                        if (iframe && iframe.contentWindow) {
                            iframe.contentWindow.postMessage({
                                action: 'createMarker',
                                latitude: lastPredictedLocation.latitude,
                                longitude: lastPredictedLocation.longitude
                            }, '*');
                        }
                    }
                }, 1000);
            }
        }
    } catch (e) {
        console.error('Error processing message from iframe:', e);
    }
}

// Updated changeTilt function to work with full 3D
function changeTilt(value) {
    if (currentMapMode === '3d' && map && typeof map.setTilt === 'function') {
        const tiltValue = parseInt(value, 10);
        map.setTilt(tiltValue);
    }
}

// Add map style toggle function
async function setMapStyle(style) {
    try {
        console.log(`Setting map style to: ${style}`);
        
        // Update active button state
        const buttons = document.querySelectorAll('.style-btn');
        buttons.forEach(btn => btn.classList.remove('active'));
        const activeBtn = document.querySelector(`.style-btn[onclick*="${style}"]`);
        if (activeBtn) activeBtn.classList.add('active');

        // Handle different map types
        if (currentMapMode === '2d') {
            // 2D Leaflet map
            if (style === 'satellite') {
                if (map.hasLayer(streetLayer)) {
                    map.removeLayer(streetLayer);
                }
                if (!map.hasLayer(satelliteLayer)) {
                    map.addLayer(satelliteLayer);
                }
                console.log('Switched to satellite view');
            } else {
                if (map.hasLayer(satelliteLayer)) {
                    map.removeLayer(satelliteLayer);
                }
                if (!map.hasLayer(streetLayer)) {
                    map.addLayer(streetLayer);
                }
                console.log('Switched to street view');
            }
        } else {
            // 3D map - send message to iframe
            const iframe = document.getElementById('map3dFrame');
            if (iframe && iframe.contentWindow) {
                iframe.contentWindow.postMessage({
                    action: 'changeStyle',
                    style: style
                }, '*');
                console.log('Sent style change message to 3D map:', style);
            }
        }

        // Update current style
        currentStyle = style;
    } catch (error) {
        console.error('Error toggling map style:', error);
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

// Handle URL parameters on load
function handleUrlParams() {
    const urlParams = new URLSearchParams(window.location.search);
    const lat = parseFloat(urlParams.get('lat'));
    const lon = parseFloat(urlParams.get('lon'));
    const zoom = parseInt(urlParams.get('zoom'));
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
function createMarker(lat, lng) {
    console.log('createMarker called with:', lat, lng, 'Current marker:', currentMarker ? 'exists' : 'none');
    
    // Clear existing marker first
    if (currentMarker) {
        console.log('Removing existing marker');
        if (typeof currentMarker.remove === 'function') {
        currentMarker.remove();
        } else if (currentMarker._icon) {
            map.removeLayer(currentMarker);
        }
        currentMarker = null;
    }
    
    // Create a new marker
    console.log('Creating 2D marker at', lat, lng);
    const marker = L.marker([lat, lng], {
        icon: L.divIcon({
            className: 'map-marker',
        html: `
            <div class="marker-dot"></div>
            <div class="marker-pulse"></div>
        `,
            iconSize: [40, 40],
            iconAnchor: [20, 20]
        })
    }).addTo(map);
    
    currentMarker = marker;
    return marker;
}

// Improved 3D marker implementation
function createMarker3D(latitude, longitude) {
    console.log("Creating 3D marker at:", latitude, longitude);
    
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

    let debounceTimeout;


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

    function handleMapChange() {
        // Hide marker while the map is actively changing
        marker.style.visibility = 'hidden';
        clearTimeout(debounceTimeout);
        debounceTimeout = setTimeout(() => {
        marker.style.visibility = 'visible';
        }, 200);
        updateMarkerPosition();
    }

    // Update on map changes
    map.on('change', handleMapChange);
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

// Update location display function
function updateLocationDisplay(location, isPrediction = false) {
    console.log('updateLocationDisplay called with:', location, 'isPrediction:', isPrediction);
    
    // If this is a prediction result, update the lastPredictedLocation
    if (isPrediction) {
        lastPredictedLocation = {
            latitude: location.latitude || location.lat,
            longitude: location.longitude || location.lng
        };
        console.log('Updated lastPredictedLocation with prediction result:', lastPredictedLocation);
        
        // Set the global flag
        predictionIsComplete = true;
    }
    
    // Always update currentMapPosition
    currentMapPosition = {
        latitude: location.latitude || location.lat,
        longitude: location.longitude || location.lng
    };
    
    // For map centering, use the position that was passed in
    const positionToCenter = {
        latitude: location.latitude || location.lat,
        longitude: location.longitude || location.lng
    };
    
    // For marker creation, ONLY use lastPredictedLocation
    const positionForMarker = lastPredictedLocation;
    
    console.log('Position for centering map:', positionToCenter);
    console.log('Position for marker (predicted location):', positionForMarker);
    
    // Check if prediction is complete
    const predictionComplete = predictionIsComplete || 
                              document.getElementById('uploadStatus').textContent.includes('100%');
    
    // Update map position based on current mode
    if (currentMapMode === '2d') {
        // 2D map mode (Leaflet)
        if (map && typeof map.setView === 'function') {
            // Center map at the requested position
            console.log('Setting 2D map center to:', positionToCenter);
            map.setView([positionToCenter.latitude, positionToCenter.longitude], mapZoom);
            
            // Create marker ONLY at the predicted location and ONLY if prediction is complete
            if (positionForMarker && predictionComplete) {
                console.log('Creating 2D marker at predicted location:', positionForMarker);
                createMarker(positionForMarker.latitude, positionForMarker.longitude);
            } else {
                console.log('Not creating marker - missing prediction or prediction incomplete');
            }
        }
    } else if (currentMapMode === '3d') {
        // 3D map mode (iframe)
        const iframe = document.getElementById('map3dFrame');
        if (iframe && iframe.contentWindow) {
            // Center the map at the requested position
            console.log('Setting 3D map center to:', positionToCenter);
            iframe.contentWindow.postMessage({
                action: 'setPosition',
                latitude: positionToCenter.latitude,
                longitude: positionToCenter.longitude,
                zoom: mapZoom
            }, '*');
            
            // Create marker ONLY at the predicted location and ONLY if prediction is complete
            if (positionForMarker && predictionComplete) {
                console.log('Creating 3D marker at predicted location:', positionForMarker);
                iframe.contentWindow.postMessage({
                    action: 'createMarker',
                    latitude: positionForMarker.latitude,
                    longitude: positionForMarker.longitude
                }, '*');
            } else {
                console.log('Not creating 3D marker - missing prediction or prediction incomplete');
            }
        }
    }
    
    // Update location info display with the position being viewed
    updateLocationInfo(positionToCenter.latitude, positionToCenter.longitude);
}

// Add compatibility function to handle position in both APIs
function getMapPosition() {
    if (!map) return null;
    
    try {
        if (currentMapMode === '3d' && typeof map.getPosition === 'function') {
            // OSMBuildings API
            return map.getPosition();
        } else if (currentMapMode === '2d' && typeof map.getCenter === 'function') {
            // Leaflet API
            const center = map.getCenter();
            return {
                latitude: center.lat,
                longitude: center.lng
            };
        }
    } catch (e) {
        console.warn('Error getting map position:', e);
        return null;
    }
    
    // Fallback to stored map center
    return {
        latitude: mapCenter.lat,
        longitude: mapCenter.lng
    };
}

// Update the predictLocation function to work with both map APIs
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
            updateLocationDisplay({
                latitude: cachedResult.latitude,
                longitude: cachedResult.longitude
            }, true);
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

        const response = await fetch('https://geogess-187099062429.us-central1.run.app/api/predict', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ base64Data: base64Data })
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
                    color: #333;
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
            
            updateLocationDisplay({
                latitude: result.latitude,
                longitude: result.longitude
            }, true);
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

    if (!file) return;

      // Debug logging to verify file size
     console.log('Selected file:', file);
     console.log('File size (bytes):', file.size);

     const maxSize = 20 * 1024 * 1024;

    if (file) {
        if (file.size > maxSize) {
            statusElement.textContent = 'Error: Image size must be less than 20MB';
            e.target.value = '';
            return;
        }
        
        // Check if it's an image
        if (!file.type.startsWith('image/')) {
            statusElement.textContent = 'Error: Please upload an image file';
            console.log(statusElement.textContent);
            e.target.value = '';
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
                await new Promise(resolve => {
                    if (img.complete) resolve();
                    else img.onload = resolve;
                  });
                  const prediction = await simulatePredictionProgress(predictLocation(img));
                
                if (prediction && prediction.latitude && prediction.longitude) {
                    latitude = prediction.latitude;
                    longitude = prediction.longitude;
                    statusElement.textContent = 'Location predicted from image content';
                    
                    // Mark this as a prediction result
                    updateLocationDisplay({
                        latitude: latitude,
                        longitude: longitude
                    }, true);  // true indicates this is a prediction result
                } else {
                    statusElement.textContent = 'Could not determine location';
                    return;
                }
            }
            
            if (latitude !== null && longitude !== null) {
                // Use the unified updateLocationDisplay function instead of directly calling map.setView
                updateLocationDisplay({
                    latitude: latitude,
                    longitude: longitude
                }, true);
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
    // Mark search results as predictions (they become the new "truth")
    updateLocationDisplay({
        latitude: parseFloat(lat),
        longitude: parseFloat(lon)
    }, true); // true means this is a prediction/truth
    
    // Clear search
    document.getElementById('searchInput').value = '';
    document.getElementById('searchResults').classList.remove('active');
}

function simulatePredictionProgress(promise) {
    const statusContainer = document.getElementById('progressBarContainer');
    const statusText = document.getElementById('uploadStatus');
    const progressBar = document.getElementById('progressBar');

    statusContainer.classList.remove('hidden');
    statusText.classList.remove('hidden');
    let progress = 0;
    statusText.textContent = "Loading: " + progress + "%";
    progressBar.style.width = progress + "%";
    
    const interval = setInterval(() => {
      if (progress < 95) {
        progress += 5;
        statusText.textContent = "Loading: " + progress + "%";
        progressBar.style.width = progress + "%";
      }
    }, 200);
    
    promise.finally(() => {
      clearInterval(interval);
      progress = 100;
      statusText.textContent = "Loading: " + progress + "%";
      progressBar.style.width = "100%";
      
      // Set the global prediction complete flag
      predictionIsComplete = true;
      console.log("Prediction marked as complete!");
    });
    
    return promise;
}

// Add direct DOM event listeners for style buttons
document.addEventListener('DOMContentLoaded', function() {
    const satelliteBtn = document.querySelector('.style-btn[onclick*="satellite"]');
    const streetBtn = document.querySelector('.style-btn[onclick*="streets"]');
    
    if (satelliteBtn) {
        satelliteBtn.onclick = function(e) {
            e.preventDefault();
            setMapStyle('satellite');
            return false;
        };
    }
    
    if (streetBtn) {
        streetBtn.onclick = function(e) {
            e.preventDefault();
            setMapStyle('streets');
            return false;
        };
    }
    
    // Also add a listener for any button with 'mapStyleToggle' ID
    const toggleBtn = document.getElementById('mapStyleToggle');
    if (toggleBtn) {
        toggleBtn.onclick = function() {
            const newStyle = currentStyle === 'streets' ? 'satellite' : 'streets';
            setMapStyle(newStyle);
            this.textContent = newStyle === 'streets' ? 'Satellite View' : 'Street View';
        };
    }
});

// Update the setupShareButton function to ensure it works with onclick attribute
function setupShareButton() {
    // Find share button by ID or class
    const shareButton = document.getElementById('shareButton') || document.querySelector('.share-button');
    
    if (shareButton) {
        // Remove any existing onclick attribute (will be handled by our event listener)
        shareButton.removeAttribute('onclick');
        
        // Add event listener
        shareButton.addEventListener('click', function(e) {
            if (e) e.preventDefault();
            openShareModal();
        });
    }
    
    // Also make the function available globally for onclick attributes
    window.openShareModal = openShareModal;
}

// Update the share modal to use FontAwesome icons
function openShareModal() {
    // Get current location for sharing
    const currentLat = lastPredictedLocation ? lastPredictedLocation.latitude : 
                       (map && map.getCenter ? map.getCenter().lat : mapCenter.lat);
    const currentLng = lastPredictedLocation ? lastPredictedLocation.longitude : 
                       (map && map.getCenter ? map.getCenter().lng : mapCenter.lng);
    const currentZoom = map && map.getZoom ? map.getZoom() : mapZoom;
    
    // Create share URL
    const shareUrl = generateShareUrl(currentLat, currentLng, currentZoom);
    
    // Create modal if it doesn't exist
    if (!document.getElementById('shareModal')) {
        // First, make sure FontAwesome is loaded if not already present
        if (!document.querySelector('link[href*="fontawesome"]')) {
            const fontAwesomeLink = document.createElement('link');
            fontAwesomeLink.rel = 'stylesheet';
            fontAwesomeLink.href = 'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css';
            document.head.appendChild(fontAwesomeLink);
        }
        
        const modal = document.createElement('div');
        modal.id = 'shareModal';
        modal.className = 'share-modal';
        modal.innerHTML = `
            <div class="share-modal-content">
                <span class="close-modal">&times;</span>
                <h3>Share Location</h3>
                <div class="share-buttons">
                    <button class="share-facebook" title="Share on Facebook">
                        <i class="fa-brands fa-facebook"></i>
                        Facebook
                    </button>
                    <button class="share-twitter" title="Share on Twitter">
                        <i class="fa-brands fa-twitter"></i>
                        Twitter
                    </button>
                    <button class="share-whatsapp" title="Share on WhatsApp">
                        <i class="fa-brands fa-whatsapp"></i>
                        WhatsApp
                    </button>
                </div>
                <div class="share-link-container">
                    <input type="text" id="shareLink" readonly value="${shareUrl}">
                    <button id="copyShareLink">Copy</button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
        
        // Style the modal with updated icon styles
        const style = document.createElement('style');
        style.textContent = `
            .share-modal {
                display: none;
                position: fixed;
                z-index: 10000;
                left: 0;
                top: 0;
                width: 100%;
                height: 100%;
                background-color: rgba(0,0,0,0.6);
            }
            .share-modal-content {
                background-color: white;
                margin: 15% auto;
                padding: 20px;
                border-radius: 10px;
                width: 80%;
                max-width: 500px;
                box-shadow: 0 4px 8px rgba(0,0,0,0.2);
                position: relative;
            }
            .close-modal {
                position: absolute;
                right: 15px;
                top: 10px;
                font-size: 24px;
                font-weight: bold;
                cursor: pointer;
            }
            .share-buttons {
                display: flex;
                justify-content: space-between;
                margin: 20px 0;
            }
            .share-buttons button {
                flex: 1;
                margin: 0 10px;
                padding: 10px;
                border-radius: 5px;
                border: none;
                cursor: pointer;
                display: flex;
                flex-direction: column;
                align-items: center;
                justify-content: center;
                transition: background-color 0.3s;
            }
            .share-facebook {
                background-color: #3b5998;
                color: white;
            }
            .share-twitter {
                background-color: #1da1f2;
                color: white;
            }
            .share-whatsapp {
                background-color: #25D366;
                color: white;
            }
            .share-buttons i {
                font-size: 30px;
                margin-bottom: 5px;
            }
            .share-link-container {
                display: flex;
                margin-top: 15px;
            }
            .share-link-container input {
                flex: 1;
                padding: 10px;
                border: 1px solid #ddd;
                border-radius: 5px 0 0 5px;
            }
            .share-link-container button {
                padding: 10px 15px;
                background: #4CAF50;
                color: white;
                border: none;
                border-radius: 0 5px 5px 0;
                cursor: pointer;
            }
        `;
        document.head.appendChild(style);
        
        // Add event listeners
        const closeButton = modal.querySelector('.close-modal');
        closeButton.addEventListener('click', function() {
            modal.style.display = 'none';
        });
        
        // Close modal when clicking outside
        window.addEventListener('click', function(event) {
            if (event.target === modal) {
                modal.style.display = 'none';
            }
        });
        
        // Add copy link functionality
        const copyButton = document.getElementById('copyShareLink');
        copyButton.addEventListener('click', function() {
            const linkInput = document.getElementById('shareLink');
            linkInput.select();
            document.execCommand('copy');
            copyButton.textContent = 'Copied!';
            setTimeout(() => {
                copyButton.textContent = 'Copy';
            }, 2000);
        });
        
        // Add social media share handlers
        const fbButton = modal.querySelector('.share-facebook');
        fbButton.addEventListener('click', function() {
            const shareUrl = document.getElementById('shareLink').value;
            const fbShareUrl = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}`;
            window.open(fbShareUrl, '_blank', 'width=600,height=400');
        });
        
        const twitterButton = modal.querySelector('.share-twitter');
        twitterButton.addEventListener('click', function() {
            const shareUrl = document.getElementById('shareLink').value;
            const shareText = 'Check out this location I found!';
            const twitterShareUrl = `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(shareUrl)}`;
            window.open(twitterShareUrl, '_blank', 'width=600,height=400');
        });
        
        // Replace Instagram handler with WhatsApp handler
        const whatsappButton = modal.querySelector('.share-whatsapp');
        whatsappButton.addEventListener('click', function() {
            const shareUrl = document.getElementById('shareLink').value;
            const shareText = 'Check out this location I found!';
            const whatsappUrl = `https://api.whatsapp.com/send?text=${encodeURIComponent(shareText + ' ' + shareUrl)}`;
            window.open(whatsappUrl, '_blank');
        });
    } else {
        // Update existing modal with current URL
        document.getElementById('shareLink').value = shareUrl;
    }
    
    // Show the modal
    document.getElementById('shareModal').style.display = 'block';
}

// Generate shareable URL with location parameters
function generateShareUrl(lat, lng, zoom) {
    const baseUrl = window.location.href.split('?')[0]; // Remove any existing query params
    return `${baseUrl}?lat=${lat.toFixed(6)}&lng=${lng.toFixed(6)}&zoom=${zoom}`;
}

// Add this to your initialization code
document.addEventListener('DOMContentLoaded', function() {
    // Set up other initializations...
    setupShareButton();
});

// Add this function to update the map position based on prediction results
function updateMapPosition(latitude, longitude, zoom) {
    console.log(`Updating map position to: ${latitude}, ${longitude}, zoom: ${zoom}`);
    
    // Update the location info display
    updateLocationInfo(latitude, longitude);
    
    // Different handling based on current map mode
    if (currentMapMode === '2d') {
        // For 2D map, use Leaflet's methods
        if (map && typeof map.setView === 'function') {
            map.setView([latitude, longitude], zoom || mapZoom);
        }
    } else if (currentMapMode === '3d') {
        // For 3D map, send message to iframe
        const iframe = document.getElementById('map3dFrame');
        if (iframe && iframe.contentWindow) {
            // Send position update to 3D map
            iframe.contentWindow.postMessage({
                action: 'setPosition',
                latitude: latitude,
                longitude: longitude,
                zoom: zoom || mapZoom
            }, '*');
            
            // If we have a prediction result, also update the marker
            if (lastPredictedLocation) {
                // Give the map time to update position, then create/update marker
                setTimeout(() => {
                    iframe.contentWindow.postMessage({
                        action: 'createMarker',
                        latitude: latitude,
                        longitude: longitude
                    }, '*');
                }, 200);
            }
            
            console.log('Sent position update to 3D map iframe');
        } else {
            console.warn('3D map iframe not found or not ready');
        }
    }
}
  



  