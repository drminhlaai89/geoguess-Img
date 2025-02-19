// Copy coordinates function (unchanged)
function copyCoordinates() {
    const lat = document.getElementById('lat').textContent;
    const lng = document.getElementById('lng').textContent;
    const coordinates = `${lat}, ${lng}`;
    navigator.clipboard.writeText(coordinates).then(() => {
      const btn = document.querySelector('.copy-coordinates');
      const originalText = btn.textContent;
      btn.textContent = '✓';
      setTimeout(() => (btn.textContent = originalText), 1000);
    });
}

// Open the prediction sidebar and hide the open button
function openPredictionPanel() {
    document.querySelector('.sidebar-prediction').classList.remove('hidden');
    document.getElementById('panelOpenButton').classList.add('hidden');
}
// Close the prediction sidebar and show the open button again
function closePredictionPanel() {
    document.querySelector('.sidebar-prediction').classList.add('hidden');
    document.getElementById('panelOpenButton').classList.remove('hidden');
}
function closePopup() {
    document.getElementById('popup').style.display = 'none';
}