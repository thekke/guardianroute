// State Variables
let incidents = [];
let resources = {};
let activeIncidentId = null;
let overrideMode = false;
let isSubmitting = false;
let autoDispatch = false;

function setIncidents(newIncidents) {
    if (!newIncidents) return;
    for (let newInc of newIncidents) {
        const localInc = incidents.find(i => i.id === newInc.id);
        if (localInc && newInc.status === 'Active' && localInc.status === 'Active') {
            newInc.release_time_left = localInc.release_time_left;
        }
    }
    incidents = newIncidents;
}

// Leaflet Map Variables
let map = null;
let activeMarkers = {};

// DOM Elements
const incidentInput = document.getElementById('incident-input');
const triggerBtn = document.getElementById('trigger-btn');
const incidentsTableBody = document.getElementById('incidents-table-body');
const routingContent = document.getElementById('routing-content');
const resourcesGrid = document.getElementById('resources-grid');
const resetBtn = document.getElementById('reset-btn');
const feedCount = document.getElementById('feed-count');
const resourceCount = document.getElementById('resource-count');

// Top summary bar elements
const countAmbulances = document.getElementById('count-ambulances');
const countFire = document.getElementById('count-fire');
const countPolice = document.getElementById('count-police');
const countRescue = document.getElementById('count-rescue');
const autoDispatchToggle = document.getElementById('auto-dispatch-toggle');
const toggleStatusText = document.getElementById('toggle-status-text');

// Initialize Dashboard
document.addEventListener('DOMContentLoaded', () => {
    initMap();
    fetchState(true);
    fetchAutoDispatchConfig();
    setupEventListeners();
    
    // Core state polling (every 4s)
    setInterval(() => {
        if (!isSubmitting && !overrideMode) {
            fetchState(false);
        }
    }, 4000);
    
    // Asynchronous Countdown Timer Interval (every 1s)
    setInterval(updateCountdowns, 1000);
});

// Map Initialization (Camperdown NSW 2050)
function initMap() {
    // Camperdown NSW center coordinates
    const camperdownCenter = [-33.8895, 151.1829];
    
    map = L.map('map', {
        center: camperdownCenter,
        zoom: 15,
        zoomControl: true
    });
    
    // Load Premium Dark CartoDB basemap
    L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>',
        subdomains: 'abcd',
        maxZoom: 20
    }).addTo(map);
}

// Event Listeners Setup
function setupEventListeners() {
    triggerBtn.addEventListener('click', handleTriggerIncident);
    resetBtn.addEventListener('click', handleResetSession);
    autoDispatchToggle.addEventListener('change', handleAutoDispatchToggleChange);
    
    const demoBtn = document.getElementById('demo-btn');
    if (demoBtn) {
        demoBtn.addEventListener('click', handleGuidedDemoScenario);
    }
}

async function fetchAutoDispatchConfig() {
    try {
        const response = await fetch('/api/config/autodispatch');
        if (response.ok) {
            const data = await response.json();
            autoDispatch = data.auto_dispatch;
            autoDispatchToggle.checked = autoDispatch;
            updateToggleStatusUI(autoDispatch);
        }
    } catch (error) {
        console.error('Error fetching auto-dispatch config:', error);
    }
}

async function handleAutoDispatchToggleChange() {
    const isChecked = autoDispatchToggle.checked;
    updateToggleStatusUI(isChecked);
    
    try {
        const response = await fetch('/api/config/autodispatch', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ enabled: isChecked })
        });
        
        if (response.ok) {
            const data = await response.json();
            autoDispatch = data.auto_dispatch;
        }
    } catch (error) {
        console.error('Error updating auto-dispatch config:', error);
        autoDispatchToggle.checked = autoDispatch;
        updateToggleStatusUI(autoDispatch);
    }
}

function updateToggleStatusUI(enabled) {
    if (enabled) {
        toggleStatusText.textContent = 'AUTONOMOUS (ACTIVE)';
        toggleStatusText.className = 'toggle-status status-auto';
    } else {
        toggleStatusText.textContent = 'MANUAL (HITL)';
        toggleStatusText.className = 'toggle-status status-manual';
    }
}

// Fetch Incidents & Resources
async function fetchState(isInitial = false) {
    try {
        const incidentsResponse = await fetch('/api/incidents');
        const resourcesResponse = await fetch('/api/resources');
        
        if (incidentsResponse.ok && resourcesResponse.ok) {
            const serverIncidents = await incidentsResponse.json();
            
            setIncidents(serverIncidents);
            resources = await resourcesResponse.json();
            
            // Auto-select first active case if none selected
            if (isInitial && incidents.length > 0 && !activeIncidentId) {
                const pending = incidents.find(inc => inc.status === 'Triage' || inc.status === 'Active');
                if (pending) {
                    activeIncidentId = pending.id;
                } else {
                    activeIncidentId = incidents[incidents.length - 1].id;
                }
            }
            
            renderFeed();
            renderResources();
            renderConsole();
            updateMapMarkers();
            
            // Pan map to active case on load
            if (isInitial && activeIncidentId) {
                panMapToIncident(activeIncidentId);
            }
        }
    } catch (error) {
        console.error('Error fetching dashboard state:', error);
    }
}

// Map Marker Synchronization
function updateMapMarkers() {
    if (!map) return;
    
    // Get currently active incident IDs
    const currentIncidentIds = incidents.map(inc => inc.id);
    
    // Remove markers that are no longer active/present or resolved
    Object.keys(activeMarkers).forEach(id => {
        const inc = incidents.find(i => i.id === id);
        if (!currentIncidentIds.includes(id) || (inc && inc.status === 'Resolved')) {
            map.removeLayer(activeMarkers[id]);
            delete activeMarkers[id];
        }
    });
    
    // Add/Update markers for unresolved incidents
    incidents.forEach(inc => {
        if (inc.status === 'Resolved') return;
        
        const lat = inc.latitude;
        const lng = inc.longitude;
        
        if (!lat || !lng) return;
        
        const categoryEmojis = {
            'Fire': '🔥',
            'Medical': '🩺',
            'Police': '🚨',
            'Traffic': '🚗',
            'Rescue': '🛟'
        };
        const categoryEmoji = categoryEmojis[inc.category] || '🚨';
        const pulseColorClass = `pulse-${(inc.category || 'police').toLowerCase()}`;
        
        // Build dispatched unit overlay badges
        let badgeHtml = '';
        if (inc.dispatched_units && inc.dispatched_units.length > 0) {
            const uniqueTypes = new Set();
            inc.dispatched_units.forEach(u => {
                if (u.startsWith('Ambulance')) uniqueTypes.add('🚑');
                else if (u.startsWith('Police')) uniqueTypes.add('🚓');
                else if (u.startsWith('Fire Engine')) uniqueTypes.add('🚒');
                else if (u.startsWith('Rescue Squad')) uniqueTypes.add('🛟');
            });
            
            if (uniqueTypes.size > 0) {
                badgeHtml = `<div class="marker-badge-container">`;
                uniqueTypes.forEach(emoji => {
                    badgeHtml += `<div class="marker-badge">${emoji}</div>`;
                });
                badgeHtml += `</div>`;
            }
        }
        
        const markerHtml = `
            <div class="beacon-wrapper">
                <div class="pulsing-beacon-category ${pulseColorClass}">${categoryEmoji}</div>
                ${badgeHtml}
            </div>
        `;
        
        const beaconIcon = L.divIcon({
            className: '', 
            html: markerHtml,
            iconSize: [28, 28],
            iconAnchor: [14, 14]
        });
        
        if (activeMarkers[inc.id]) {
            // Update position and icon if already exists
            activeMarkers[inc.id].setLatLng([lat, lng]);
            activeMarkers[inc.id].setIcon(beaconIcon);
        } else {
            // Create new marker
            const marker = L.marker([lat, lng], { icon: beaconIcon }).addTo(map);
            
            // Popup details
            marker.bindPopup(`
                <div style="font-family: var(--font-body); font-size: 0.8rem; color: #fff;">
                    <strong>Case Profile: ${inc.id}</strong><br>
                    Severity: <span style="font-weight:bold;">${inc.severity}</span><br>
                    Status: <span style="font-weight:bold;">${inc.status}</span><br>
                    <a href="#" onclick="selectIncident('${inc.id}'); return false;" style="color: var(--color-primary); font-weight:600; text-decoration:none;">Select Case</a>
                </div>
            `);
            
            // Click handler
            marker.on('click', () => {
                selectIncident(inc.id);
            });
            
            activeMarkers[inc.id] = marker;
        }
    });
}

function panMapToIncident(id) {
    const inc = incidents.find(i => i.id === id);
    if (inc && inc.latitude && inc.longitude && map) {
        map.setView([inc.latitude, inc.longitude], 16, { animate: true });
        if (activeMarkers[id]) {
            activeMarkers[id].openPopup();
        }
    }
}

// Ingest Emergency Call
async function handleTriggerIncident() {
    const text = incidentInput.value.trim();
    if (!text) return;
    
    setLoading(true);
    try {
        const response = await fetch('/api/trigger', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ description: text })
        });
        
        if (response.ok) {
            incidentInput.value = '';
            const updatedState = await response.json();
            setIncidents(updatedState.incidents || []);
            resources = updatedState.resource_status || {};
            
            if (updatedState.active_incident_id) {
                activeIncidentId = updatedState.active_incident_id;
                panMapToIncident(activeIncidentId);
            }
            
            overrideMode = false;
            fetchState();
        }
    } catch (error) {
        console.error('Error triggering incident:', error);
    } finally {
        setLoading(false);
    }
}

// Dispatch Approve
async function handleApproveDispatch() {
    if (!activeIncidentId) return;
    
    isSubmitting = true;
    renderConsole();
    
    try {
        const response = await fetch('/api/resume', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ decision: 'approve' })
        });
        
        if (response.ok) {
            const updatedState = await response.json();
            setIncidents(updatedState.incidents || []);
            resources = updatedState.resource_status || {};
            overrideMode = false;
            fetchState();
        }
    } catch (error) {
        console.error('Error approving dispatch:', error);
    } finally {
        isSubmitting = false;
    }
}

// Dispatch Custom/Override Submit
async function handleOverrideSubmit() {
    if (!activeIncidentId) return;
    
    const selectedCheckboxes = document.querySelectorAll('.unit-checkbox:checked');
    const overrideUnits = Array.from(selectedCheckboxes).map(cb => cb.value);
    
    if (overrideUnits.length === 0) {
        alert('Please select at least one unit to dispatch.');
        return;
    }
    
    isSubmitting = true;
    renderConsole();
    
    try {
        const response = await fetch('/api/resume', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                decision: 'override',
                units: overrideUnits
            })
        });
        
        if (response.ok) {
            const updatedState = await response.json();
            setIncidents(updatedState.incidents || []);
            resources = updatedState.resource_status || {};
            overrideMode = false;
            fetchState();
        }
    } catch (error) {
        console.error('Error submitting override dispatch:', error);
    } finally {
        isSubmitting = false;
    }
}

// Resolve Case
async function handleResolveCase(incidentId) {
    try {
        const response = await fetch('/api/resolve', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ incident_id: incidentId })
        });
        
        if (response.ok) {
            const updatedState = await response.json();
            setIncidents(updatedState.incidents || []);
            resources = updatedState.resource_status || {};
            
            // Clean map marker popup
            if (activeMarkers[incidentId]) {
                map.removeLayer(activeMarkers[incidentId]);
                delete activeMarkers[incidentId];
            }
            
            fetchState();
        }
    } catch (error) {
        console.error('Error resolving incident:', error);
    }
}

// Manual Resource Status Change
async function handleResourceStatusChange(unit, newStatus) {
    try {
        const response = await fetch('/api/resource/status', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ unit: unit, status: newStatus })
        });
        
        if (response.ok) {
            fetchState();
        }
    } catch (error) {
        console.error('Error updating resource status:', error);
    }
}

// Reset Session
async function handleResetSession() {
    if (!confirm('Are you sure you want to clear all incidents and reset all resources?')) return;
    
    try {
        const response = await fetch('/api/reset', { method: 'POST' });
        if (response.ok) {
            activeIncidentId = null;
            overrideMode = false;
            
            // Clear map layers
            Object.keys(activeMarkers).forEach(id => {
                map.removeLayer(activeMarkers[id]);
            });
            activeMarkers = {};
            
            fetchState(true);
        }
    } catch (error) {
        console.error('Error resetting session:', error);
    }
}

// Guided Demo Scenario
async function handleGuidedDemoScenario() {
    isSubmitting = true;
    overrideMode = false;
    
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    
    routingContent.innerHTML = `
        <div class="text-center" style="padding: 2rem 0; color: var(--text-muted);">
            <i data-lucide="loader" class="animate-spin" style="width: 32px; height: 32px; margin-bottom: 1rem;"></i>
            <h3>Setting up Guided Demo...</h3>
            <p>1. Resetting active sessions and disabling auto-dispatch...</p>
        </div>
    `;
    lucide.createIcons();
    
    try {
        // Step 1: Reset session
        await fetch('/api/reset', { method: 'POST' });
        activeIncidentId = null;
        Object.keys(activeMarkers).forEach(id => map.removeLayer(activeMarkers[id]));
        activeMarkers = {};
        
        // Step 2: Ensure Auto-Dispatch is turned OFF
        await fetch('/api/config/autodispatch', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ enabled: false })
        });
        autoDispatch = false;
        autoDispatchToggle.checked = false;
        updateToggleStatusUI(false);

        // Step 3: Trigger Incident 1 (Saturating Fire)
        routingContent.innerHTML = `
            <div class="text-center" style="padding: 2rem 0; color: var(--text-muted);">
                <i data-lucide="loader" class="animate-spin" style="width: 32px; height: 32px; margin-bottom: 1rem;"></i>
                <h3>Setting up Guided Demo...</h3>
                <p>2. Ingesting structural fire (Incident 1)...</p>
            </div>
        `;
        lucide.createIcons();

        let resp = await fetch('/api/trigger', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ description: "Major structural fire at 12 Parramatta Road, Camperdown NSW 2050. Thick smoke, multiple occupants trapped." })
        });
        let stateData = await resp.json();
        
        // Find the newly created incident id
        let incs = stateData.incidents || [];
        let inc1 = incs[incs.length - 1];
        
        if (!inc1) throw new Error("Failed to trigger Incident 1");

        // Force a UI refresh to show Incident 1 in Triage state
        activeIncidentId = inc1.id;
        isSubmitting = false;
        await fetchState(true);

        // Pause to let browser repaint before showing alert 1
        await sleep(350);
        alert(
            "STEP 1: Incident Ingestion & Pending Triage\n\n" +
            "Incident 1 (Structural Fire) has been ingested and triaged as CRITICAL.\n\n" +
            "Click OK to dispatch all 7 local emergency units to this scene, which will saturate 100% of local capacity."
        );

        isSubmitting = true;
        // Step 4: Dispatch all 7 local units to Incident 1 to saturate the fleet
        routingContent.innerHTML = `
            <div class="text-center" style="padding: 2rem 0; color: var(--text-muted);">
                <i data-lucide="loader" class="animate-spin" style="width: 32px; height: 32px; margin-bottom: 1rem;"></i>
                <h3>Setting up Guided Demo...</h3>
                <p>3. Dispatching all 7 local units to Incident 1 (Available = 0)...</p>
            </div>
        `;
        lucide.createIcons();

        await fetch('/api/resume', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                decision: "override",
                units: ["Ambulance A", "Ambulance B", "Fire Engine 1", "Fire Engine 2", "Police Cruiser 1", "Police Cruiser 2", "Rescue Squad 1"]
            })
        });

        // Force a UI refresh to show units dispatched and available count = 0
        isSubmitting = false;
        await fetchState(true);

        // Pause to let browser repaint before showing alert 2
        await sleep(350);
        alert(
            "STEP 2: Municipal Saturation Confirmed\n\n" +
            "All 7 local emergency units are now En Route. Available local capacity is 0%.\n\n" +
            "Click OK to ingest Incident 2 (Medical Call) and observe how GuardianRoute coordinates mutual-aid resource borrowing."
        );

        isSubmitting = true;
        // Step 5: Trigger Incident 2 (Medical Call under Saturation)
        routingContent.innerHTML = `
            <div class="text-center" style="padding: 2rem 0; color: var(--text-muted);">
                <i data-lucide="loader" class="animate-spin" style="width: 32px; height: 32px; margin-bottom: 1rem;"></i>
                <h3>Setting up Guided Demo...</h3>
                <p>4. Ingesting Incident 2 (Medical) & coordinating mutual-aid...</p>
            </div>
        `;
        lucide.createIcons();

        let resp2 = await fetch('/api/trigger', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ description: "Elderly patient collapsed with chest pain at Fisher Library, University of Sydney NSW 2006." })
        });
        
        let finalState = await resp2.json();
        isSubmitting = false;
        await fetchState(true);
        
        let finalIncs = finalState.incidents || [];
        let inc2 = finalIncs[finalIncs.length - 1];
        let recommendedStr = "";
        if (inc2) {
            activeIncidentId = inc2.id;
            renderConsole();
            renderFeed();
            
            const recUnits = inc2.recommended_units || [];
            if (recUnits.length > 1) {
                recommendedStr = recUnits.slice(0, -1).join(", ") + " and " + recUnits[recUnits.length - 1];
            } else if (recUnits.length === 1) {
                recommendedStr = recUnits[0];
            } else {
                recommendedStr = "Ambulance C (Borrowed)";
            }
        } else {
            recommendedStr = "Ambulance C (Borrowed)";
        }

        // Pause to let browser repaint before showing alert 3
        await sleep(350);
        // Final confirmation
        alert(
            "STEP 3: Mutual-Aid Coordination Active!\n\n" +
            "Because local capacity was saturated, the agent automatically initiated cross-jurisdictional borrowing:\n" +
            "• All 4 borrowed responder categories have been added, scaling the total fleet from 7 to 11.\n" +
            "• " + recommendedStr + " is recommended for this specific incident.\n\n" +
            "You can now review the AI suggested route or perform a custom override!"
        );

    } catch (error) {
        console.error("Error setting up guided demo:", error);
        isSubmitting = false;
        alert("Failed to setup guided demo. Please try again.");
        fetchState(true);
    }
}

// Local Countdown interval execution
async function updateCountdowns() {
    let stateChanged = false;
    
    for (let inc of incidents) {
        if (inc.status === 'Active' && inc.release_time_left > 0) {
            inc.release_time_left -= 1;
            stateChanged = true;
            
            // Trigger automatic resolution once timer hits zero
            if (inc.release_time_left === 0) {
                await handleResolveCase(inc.id);
            }
        }
    }
    
    if (stateChanged) {
        renderFeed();
        renderResources();
        // Only update active console timers to avoid UI disruption
        const timerVal = document.getElementById('active-countdown-timer');
        if (timerVal) {
            const activeInc = incidents.find(i => i.id === activeIncidentId);
            if (activeInc) {
                timerVal.textContent = formatTime(activeInc.release_time_left);
            }
        }
    }
}

// Helper: Format seconds to MM:SS
function formatTime(seconds) {
    if (seconds <= 0) return '00:00';
    const m = Math.floor(seconds / 60).toString().padStart(2, '0');
    const s = (seconds % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
}

// Helper: Ingest Loading Indicator
function setLoading(loading) {
    if (loading) {
        triggerBtn.disabled = true;
        triggerBtn.innerHTML = '<i data-lucide="loader" class="animate-spin"></i> Processing...';
    } else {
        triggerBtn.disabled = false;
        triggerBtn.innerHTML = '<i data-lucide="radio"></i> Ingest & Triage Report';
    }
    lucide.createIcons();
}

// --- Render Functions ---

// Left Panel: High Density Incident Table
function renderFeed() {
    if (incidents.length === 0) {
        feedCount.textContent = '0 Active';
        incidentsTableBody.innerHTML = `
            <tr>
                <td colspan="5" class="text-center text-muted" style="padding: 2rem;">No incidents ingested.</td>
            </tr>
        `;
        return;
    }
    
    const activeCount = incidents.filter(inc => inc.status !== 'Resolved').length;
    feedCount.textContent = `${activeCount} Active`;
    
    // Sort incidents latest first
    const sorted = [...incidents].reverse();
    
    incidentsTableBody.innerHTML = sorted.map(inc => {
        const isActive = inc.id === activeIncidentId ? 'class="active-row"' : '';
        const severityClass = `badge-${inc.severity.toLowerCase()}`;
        
        let statusClass = 'text-info';
        if (inc.status === 'Resolved') statusClass = 'text-green';
        if (inc.status === 'Active') statusClass = 'text-purple';
        if (inc.status === 'Triage') statusClass = 'text-orange';
        
        const dispatchedCount = inc.dispatched_units ? inc.dispatched_units.length : 0;
        const etaText = inc.status === 'Active' ? formatTime(inc.release_time_left) : '--:--';
        
        return `
            <tr ${isActive} onclick="selectIncident('${inc.id}')">
                <td style="font-weight:600;">${inc.id}</td>
                <td><span class="${statusClass}" style="font-weight:600;">${inc.status}</span></td>
                <td><span class="badge ${severityClass}">${inc.severity}</span></td>
                <td style="text-align:center; font-weight:600;">${dispatchedCount}</td>
                <td style="font-family: monospace; font-size: 0.85rem; font-weight:600;">${etaText}</td>
            </tr>
        `;
    }).join('');
}

// Selection handler
window.selectIncident = function(id) {
    activeIncidentId = id;
    overrideMode = false;
    renderFeed();
    renderConsole();
    panMapToIncident(id);
};

// Center Panel: Controls & Playbook Routing Console
function renderConsole() {
    const inc = incidents.find(i => i.id === activeIncidentId);
    
    if (!inc) {
        routingContent.innerHTML = `
            <div class="empty-state">
                <i data-lucide="activity"></i>
                <h3>No Case Selected</h3>
                <p>Select an emergency call from the triage feed table or click a map marker beacon to review recommended units and playbooks.</p>
            </div>
        `;
        lucide.createIcons();
        return;
    }
    
    const severityClass = `badge-${inc.severity.toLowerCase()}`;
    
    let statusBadgeHtml = '';
    if (inc.status === 'Triage') {
        statusBadgeHtml = `<span class="badge badge-high">Awaiting Dispatch Dispatcher Review</span>`;
    } else if (inc.status === 'Active') {
        statusBadgeHtml = `<span class="badge badge-purple">Active Response Deployed</span>`;
    } else if (inc.status === 'Resolved') {
        statusBadgeHtml = `<span class="badge badge-low">Incident Resolved</span>`;
    } else {
        statusBadgeHtml = `<span class="badge badge-info">${inc.status}</span>`;
    }
    
    // Core structure of the center panel (now rendered below the map)
    let contentHtml = `
        <div class="console-card">
            <h3>
                <i data-lucide="phone-call" class="text-secondary"></i> 
                Case Profile: ${inc.id}
            </h3>
            <div class="console-meta">
                <div class="meta-item">
                    <span class="meta-label">Time Logged</span>
                    <span class="meta-value">${inc.time}</span>
                </div>
                <div class="meta-item">
                    <span class="meta-label">Current Status</span>
                    <span class="meta-value">${statusBadgeHtml}</span>
                </div>
            </div>
            <div class="console-meta" style="margin-top: -0.5rem;">
                <div class="meta-item">
                    <span class="meta-label">AI Triage Classification</span>
                    <span class="meta-value">
                        <span class="badge ${severityClass}" style="margin-right: 0.25rem;">${inc.severity}</span>
                        <span class="badge badge-secondary">${inc.category}</span>
                    </span>
                </div>
                ${inc.status === 'Active' ? `
                <div class="meta-item">
                    <span class="meta-label">Estimated Release ETA</span>
                    <span class="meta-value" id="active-countdown-timer" style="font-family: monospace; font-size: 1rem; font-weight:700; color: var(--color-high);">
                        ${formatTime(inc.release_time_left)}
                    </span>
                </div>
                ` : ''}
            </div>
            <div class="meta-label" style="margin-bottom: 0.25rem;">Emergency Call Description</div>
            <div class="console-body">
                "${escapeHtml(inc.description)}"
            </div>
        </div>
    `;
    
    // Append dispatch recommendation or playbooks
    if (inc.status === 'Triage') {
        contentHtml += `
            <div class="console-card">
                <h3>
                    <i data-lucide="sparkles" class="text-green"></i> 
                    AI Recommended Routing (Suggested)
                </h3>
                <div class="meta-label" style="margin-bottom: 0.25rem;">Recommended Units</div>
                <div style="margin-bottom: 1rem; display: flex; gap: 0.5rem; flex-wrap: wrap;">
                    ${inc.recommended_units.length > 0 
                        ? inc.recommended_units.map(u => `<span class="badge badge-purple" style="font-size: 0.85rem; padding: 0.25rem 0.5rem;"><i data-lucide="truck" style="width: 12px; height: 12px; margin-right: 4px;"></i>${u}</span>`).join('')
                        : '<span class="text-muted">None recommended (no available units matched)</span>'
                    }
                </div>
                <div class="meta-label" style="margin-bottom: 0.25rem;">Triage Rationale</div>
                <p style="font-size: 0.875rem; color: var(--text-secondary); font-style: italic; margin-bottom: 1.5rem; border-left: 3px solid var(--color-primary); padding-left: 0.75rem;">
                     "${inc.rationale || 'Calculating dispatch choice...'}"
                </p>
                
                <div class="dispatch-actions">
                    ${isSubmitting ? `
                        <div class="text-center" style="padding: 1rem 0; color: var(--text-muted);">
                            <i data-lucide="loader" class="animate-spin" style="width: 24px; height: 24px; margin-bottom: 0.5rem;"></i>
                            <p>Sending dispatch instructions to units...</p>
                        </div>
                    ` : `
                        ${!overrideMode ? `
                            <div class="action-row">
                                <button class="btn btn-success" onclick="handleApproveDispatch()">
                                    <i data-lucide="check-circle"></i> Approve Recommended Route
                                </button>
                                <button class="btn btn-secondary" onclick="toggleOverrideMode(true)">
                                    <i data-lucide="sliders"></i> Custom Override
                                </button>
                            </div>
                        ` : `
                            <div style="border-top: 1px solid var(--border-color); padding-top: 1rem;">
                                <h4 style="font-size: 0.875rem; margin-bottom: 0.5rem; color: var(--color-purple);">Select Custom Units to Dispatch:</h4>
                                <div class="unit-grid">
                                    ${Object.keys(resources).map(unit => {
                                        const isAvailable = resources[unit].status === 'Available';
                                        const isRecommended = inc.recommended_units.includes(unit);
                                        const disabledAttr = isAvailable ? '' : 'disabled';
                                        const opacityStyle = isAvailable ? '' : 'style="opacity: 0.5; cursor: not-allowed;"';
                                        const recIndicator = isRecommended ? '<span style="font-size: 0.65rem; color: var(--color-primary); margin-left: auto;">(Rec)</span>' : '';
                                        
                                        return `
                                            <label class="unit-checkbox-label" ${opacityStyle}>
                                                <input type="checkbox" class="unit-checkbox" value="${unit}" ${disabledAttr} ${isRecommended ? 'checked' : ''}>
                                                <span>${unit}</span>
                                                ${recIndicator}
                                            </label>
                                        `;
                                    }).join('')}
                                </div>
                                <div class="action-row" style="margin-top: 1rem;">
                                    <button class="btn btn-primary" onclick="handleOverrideSubmit()">
                                        <i data-lucide="send"></i> Dispatch Selected Units
                                    </button>
                                    <button class="btn btn-secondary" onclick="toggleOverrideMode(false)">
                                        Cancel Override
                                    </button>
                                </div>
                            </div>
                        `}
                    `}
                </div>
            </div>
        `;
    } else {
        const units = inc.dispatched_units || [];
        
        contentHtml += `
            <div class="console-card">
                <h3>
                    <i data-lucide="truck" class="text-primary"></i> 
                    Deployed Response Units
                </h3>
                <div style="display: flex; gap: 0.5rem; flex-wrap: wrap; margin-bottom: 0.25rem;">
                    ${units.length > 0 
                        ? units.map(u => `<span class="badge badge-purple" style="font-size: 0.85rem; padding: 0.25rem 0.5rem;"><i data-lucide="shield" style="width: 12px; height: 12px; margin-right: 4px;"></i>${u}</span>`).join('')
                        : '<span class="text-muted">No units dispatched for this incident.</span>'
                    }
                </div>
            </div>
        `;
        
        if (inc.playbook) {
            const steps = parsePlaybook(inc.playbook);
            
            contentHtml += `
                <div class="console-card">
                    <h3>
                        <i data-lucide="clipboard-list" class="text-medium"></i> 
                        AI Crisis Response Playbook
                    </h3>
                    <p style="font-size: 0.75rem; color: var(--text-muted); margin-bottom: 0.75rem; text-transform: uppercase;">Real-Time Operational Checklist</p>
                    <div class="playbook-steps">
                        ${steps.map((step, idx) => `
                            <div class="playbook-step-item">
                                <input type="checkbox" id="step-${idx}">
                                <label for="step-${idx}" class="playbook-step-text">${escapeHtml(step)}</label>
                            </div>
                        `).join('')}
                    </div>
                </div>
            `;
        }
        
        if (inc.status !== 'Resolved') {
            contentHtml += `
                <div style="margin-top: 1rem;">
                    <button class="btn btn-success btn-full" onclick="handleResolveCase('${inc.id}')">
                        <i data-lucide="check-circle-2"></i> Force Resolve & Release Units
                    </button>
                </div>
            `;
        }
    }
    
    routingContent.innerHTML = contentHtml;
    lucide.createIcons();
}

// Toggle custom override view
window.toggleOverrideMode = function(active) {
    overrideMode = active;
    renderConsole();
};

// Parse raw markdown bullet playbooks
function parsePlaybook(playbookText) {
    if (!playbookText) return [];
    
    return playbookText.split('\n')
        .map(line => line.trim())
        .filter(line => line.startsWith('-') || line.startsWith('*') || /^\d+\./.test(line))
        .map(line => {
            return line.replace(/^[\-\*\s\d\.]+/g, '').trim();
        })
        .filter(line => line.length > 0);
}

// Center Panel: Horizontal Resource Cards Grid and Top stats counts
function renderResources() {
    const keys = Object.keys(resources);
    
    // 1. Calculate available counts by type
    let ambulancesAvailable = 0;
    let fireAvailable = 0;
    let policeAvailable = 0;
    let rescueAvailable = 0;
    
    keys.forEach(unit => {
        const unitData = resources[unit];
        if (unitData.status === 'Available') {
            if (unit.startsWith('Ambulance')) ambulancesAvailable++;
            else if (unit.startsWith('Fire Engine')) fireAvailable++;
            else if (unit.startsWith('Police Cruiser')) policeAvailable++;
            else if (unit.startsWith('Rescue Squad')) rescueAvailable++;
        }
    });
    
    // Update summary counts
    countAmbulances.textContent = ambulancesAvailable;
    countFire.textContent = fireAvailable;
    countPolice.textContent = policeAvailable;
    countRescue.textContent = rescueAvailable;
    
    if (keys.length === 0) {
        resourceCount.textContent = '0 Units';
        resourcesGrid.innerHTML = `
            <div class="text-center text-muted" style="grid-column: 1 / -1; padding: 2rem;">No units registered.</div>
        `;
        return;
    }
    
    resourceCount.textContent = `${keys.length} Units`;
    
    resourcesGrid.innerHTML = keys.map(unit => {
        const unitData = resources[unit];
        const status = unitData.status;
        const origin = unitData.origin || 'Local';
        
        // Find which active incident this resource is currently dispatched to
        const activeInc = incidents.find(inc => inc.status === 'Active' && inc.dispatched_units && inc.dispatched_units.includes(unit));
        const etaText = activeInc ? formatTime(activeInc.release_time_left) : '--:--';
        
        // Dynamically transition status from En Route to On Scene after 10 seconds of travel
        let displayStatus = status;
        if (status === 'En Route' && activeInc && unitData.eta) {
            const elapsedTime = unitData.eta - activeInc.release_time_left;
            if (elapsedTime >= 10) {
                displayStatus = 'On Scene';
            }
        }
        
        let selectClass = 'available';
        if (displayStatus === 'En Route') selectClass = 'en-route';
        if (displayStatus === 'On Scene') selectClass = 'on-scene';
        
        let originBadgeClass = origin === 'Borrowed' ? 'badge-purple' : 'badge-info';
        
        return `
            <div class="resource-card">
                <div class="resource-card-title">
                    <span>${unit}</span>
                    <span class="badge ${originBadgeClass}">${origin}</span>
                </div>
                <div class="resource-card-meta">
                    <span>ETA: <strong style="font-family: monospace;">${etaText}</strong></span>
                </div>
                <div class="resource-status-select-wrap">
                    <select class="resource-status-select ${selectClass}" onchange="handleResourceStatusChange('${unit}', this.value)">
                        <option value="Available" ${displayStatus === 'Available' ? 'selected' : ''}>Available</option>
                        <option value="En Route" ${displayStatus === 'En Route' ? 'selected' : ''}>En Route</option>
                        <option value="On Scene" ${displayStatus === 'On Scene' ? 'selected' : ''}>On Scene</option>
                    </select>
                </div>
            </div>
        `;
    }).join('');
}

// Simple HTML escaping helper
function escapeHtml(str) {
    if (!str) return '';
    return str
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}
