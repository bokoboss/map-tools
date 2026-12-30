// --- Map Initialization ---
const compact = matchMedia('(max-width: 700px)');
const map = L.map('map', { closePopupOnClick: false, zoomControl: false, drawControl: false }).setView([13.7563, 100.5018], 13);
L.control.zoom({ position: 'bottomright' }).addTo(map);

const canvasRenderer = L.canvas();

// --- Base Map Layers ---
const baseMaps = {
    "แผนที่ปกติ": L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    }),
    "ภาพถ่ายดาวเทียม": L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, attribution: '© Esri' }),
    // Hybrid = imagery + Esri reference layers (roads, places). CARTO label tiles now require an API key.
    "ภาพถ่ายดาวเทียม (Hybrid)": L.layerGroup([
        L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
            maxZoom: 19,
            attribution: 'Tiles &copy; Esri'
        }),
        L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}', {
            maxZoom: 19,
            attribution: 'Reference &copy; Esri',
            zIndex: 2
        }),
        L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', {
            maxZoom: 19,
            zIndex: 3
        })
    ]),
    "แผนที่ภูมิประเทศ": L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', {
        maxZoom: 17,
        attribution: 'Map data: &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, <a href="http://viewfinderpanoramas.org">SRTM</a> | Map style: &copy; <a href="https://opentopomap.org">OpenTopoMap</a> (<a href="https://creativecommons.org/licenses/by-sa/3.0/">CC-BY-SA</a>)'
    }),
    "แผนที่ Humanitarian (HOT)": L.tileLayer('https://{s}.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, Tiles style by <a href="https://www.hotosm.org/" target="_blank">Humanitarian OpenStreetMap Team</a> hosted by <a href="https://openstreetmap.fr/" target="_blank">OpenStreetMap France</a>'
    })
    // CARTO light/dark removed: their tiles now show "API KEY REQUIRED". Calm light/dark maps are vector styles below.
};
let currentLayer = baseMaps["แผนที่ปกติ"];
currentLayer.addTo(map);

// --- App State ---
let markers = [];
let markerToEdit = null;
let itemToDelete = null; // Can be { type: 'marker', ... } or { type: 'shape', ... }
let shapeToEdit = null; 
let selectedColor = '#2563eb';
let radiusToEdit = null;
let newRadiusColor = '#3388ff';
let colorPickerInstance = null;
let colorPickerTarget = null;
let searchResultMarker = null;
let areLabelsVisible = true;
const presetColors = [
    ['#e11d48', 'แดงกุหลาบ'], ['#f97316', 'ส้ม'], ['#f59e0b', 'เหลืองอำพัน'], ['#84cc16', 'เขียวมะนาว'], ['#22c55e', 'เขียว'],
    ['#10b981', 'เขียวมรกต'], ['#06b6d4', 'ฟ้าอมเขียว'], ['#3b82f6', 'น้ำเงิน'], ['#8b5cf6', 'ม่วง'], ['#d946ef', 'ชมพูอมม่วง']
];
// --- Survey point types ---
// Codes are numbered per prefix; both intersection types share TMC numbering.
const SURVEY_TYPES = {
    general:      { label: 'หมุดทั่วไป (เลือกสีเอง)', prefix: '' },
    tmc_signal:   { label: 'แยกสัญญาณไฟ (TMC)', prefix: 'TMC', color: '#E24B4A' },
    tmc_unsignal: { label: 'แยกไม่มีสัญญาณไฟ (TMC)', prefix: 'TMC', color: '#D85A30' },
    uturn:        { label: 'จุดกลับรถ (UT)', prefix: 'UT', color: '#BA7517' },
    mb:           { label: 'นับรถบนช่วงถนน (MB)', prefix: 'MB', color: '#185FA5' },
    ped:          { label: 'นับคนเดิน (PC)', prefix: 'PC', color: '#1D9E75' },
    od:           { label: 'จุดสำรวจ OD', prefix: 'OD', color: '#534AB7' }
};
const SURVEY_TYPE_ORDER = Object.keys(SURVEY_TYPES);
let legendVisible = true;

function normalizeType(type) { return SURVEY_TYPES[type] ? type : 'general'; }

function surveySymbolSvg(type, size = 28) {
    const c = SURVEY_TYPES[type].color;
    const open = `<svg width="${size}" height="${size}" viewBox="0 0 28 28" xmlns="http://www.w3.org/2000/svg">`;
    switch (type) {
        case 'tmc_signal':
            return open + `<circle cx="14" cy="14" r="12" fill="${c}" stroke="#fff" stroke-width="2"/><rect x="10.5" y="6" width="7" height="16" rx="2" fill="#fff"/><circle cx="14" cy="9.5" r="1.8" fill="#E24B4A"/><circle cx="14" cy="14" r="1.8" fill="#EF9F27"/><circle cx="14" cy="18.5" r="1.8" fill="#639922"/></svg>`;
        case 'tmc_unsignal':
            return open + `<circle cx="14" cy="14" r="12" fill="${c}" stroke="#fff" stroke-width="2"/><path d="M14 6v16M6 14h16" stroke="#fff" stroke-width="3" stroke-linecap="round"/></svg>`;
        case 'uturn':
            return open + `<circle cx="14" cy="14" r="12" fill="${c}" stroke="#fff" stroke-width="2"/><path d="M10 21V12a4 4 0 0 1 8 0v6" stroke="#fff" stroke-width="2.4" fill="none" stroke-linecap="round"/><path d="M15 15.5l3 3.5 3-3.5" stroke="#fff" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
        case 'mb':
            return open + `<rect x="2" y="2" width="24" height="24" rx="4" fill="${c}" stroke="#fff" stroke-width="2"/><path d="M7 14h14M10 10.5 7 14l3 3.5M18 10.5l3 3.5-3 3.5" stroke="#fff" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
        case 'ped':
            return open + `<path d="M14 2 26 24H2Z" fill="${c}" stroke="#fff" stroke-width="2" stroke-linejoin="round"/><circle cx="14" cy="11" r="2" fill="#fff"/><path d="M14 13.5v4.5M11.5 21l2.5-3 2.5 3M11.5 15.5h5" stroke="#fff" stroke-width="1.8" stroke-linecap="round" fill="none"/></svg>`;
        case 'od':
            return open + `<path d="M14 2 24.4 8v12L14 26 3.6 20V8Z" fill="${c}" stroke="#fff" stroke-width="2" stroke-linejoin="round"/><text x="14" y="17.5" text-anchor="middle" font-size="9" font-weight="600" fill="#fff" font-family="Sarabun, sans-serif">OD</text></svg>`;
        default:
            return '';
    }
}

function createSurveyIcon(type) {
    const tall = type === 'tmc_signal';
    const pin = tall ? '<i aria-hidden="true" class="ph-fill ph-map-pin"></i>' : '';
    return L.divIcon({ html: `<div class="survey-marker-icon">${surveySymbolSvg(type)}${pin}</div>`, className: '', iconSize: [28, 28], iconAnchor: [14, 14], popupAnchor: [0, tall ? -63 : -22], tooltipAnchor: [13, 0] });
}

function iconForMarkerData(type, color) {
    return normalizeType(type) === 'general' ? createMarkerIcon(color) : createSurveyIcon(type);
}

function displayName(marker) {
    return [marker.code, marker.labelText].filter(Boolean).join(' ');
}

function nextCode(prefix, exclude, reserved) {
    if (!prefix) return '';
    const re = new RegExp(`^${prefix}-(\\d+)$`, 'i');
    let max = 0;
    markers.forEach(m => {
        if (m === exclude) return;
        const match = String(m.code || '').trim().match(re);
        if (match && Number.isSafeInteger(Number(match[1]) + 1)) max = Math.max(max, Number(match[1]));
    });
    let code;
    do {
        if (!Number.isSafeInteger(max + 1)) max = 0;
        code = `${prefix}-${String(++max).padStart(2, '0')}`;
    } while (reserved?.has(code));
    return code;
}

let isAddingText = false;
let textMarkerToEdit = null;
let tempPinLatLng = null;

// Layer group to store all drawn items (polygons, polylines)
const drawnItems = new L.FeatureGroup();
map.addLayer(drawnItems);

// --- Get DOM Elements ---
const getEl = (id) => document.getElementById(id);
const controlsContainer = getEl('controls-container');
const layerPanel = getEl('layer-panel'), toggleLayersBtn = getEl('toggle-layers-btn'), layerOptionsContainer = getEl('layer-options');
const toolPanel = getEl('main-tool-panel'), toggleToolPanelBtn = getEl('toggle-tool-panel-btn');
const addPinBtn = getEl('add-pin-btn'), pinModal = getEl('pin-modal'), savePinBtn = getEl('save-pin-btn');
const cancelPinBtn = getEl('cancel-pin-btn'), deletePinBtn = getEl('delete-pin-btn'), pinLabelInput = getEl('pin-label-input');
const toggleLabelsBtn = getEl('toggle-labels-btn'), toggleLabelsIcon = getEl('toggle-labels-icon'), deleteAllBtn = getEl('delete-all-btn');
const modalTitle = getEl('modal-title'), markerColorSelector = getEl('marker-color-selector');
const radiusManagementSection = getEl('radius-management-section');
const pinTypeSelect = getEl('pin-type-select'), pinCodeRow = getEl('pin-code-row'), pinCodeInput = getEl('pin-code-input');
const pinColorRow = getEl('pin-color-row'), toggleLegendBtn = getEl('toggle-legend-btn'), exportCsvBtn = getEl('export-csv-btn');
const deleteConfirmModal = getEl('delete-confirm-modal'), cancelDeleteBtn = getEl('cancel-delete-btn'), confirmDeleteBtn = getEl('confirm-delete-btn');
const deleteConfirmMessage = getEl('delete-confirm-message');
const deleteAllConfirmModal = getEl('delete-all-confirm-modal'), cancelDeleteAllBtn = getEl('cancel-delete-all-btn'), confirmDeleteAllBtn = getEl('confirm-delete-all-btn');

// Delete confirmations name the exact item and use a destructive verb on the button.
function shapeKindLabel(layer) {
    if (layer.isTextLabel) return 'ข้อความ';
    if (layer.isArrow) return 'ลูกศร';
    if (layer instanceof L.Circle) return 'วงกลม';
    if (layer instanceof L.Rectangle) return 'สี่เหลี่ยม';
    if (layer instanceof L.Polygon) return 'รูปหลายเหลี่ยม';
    if (layer instanceof L.Polyline) return 'เส้น';
    return 'รูปทรง';
}
function setDeleteConfirm(kind, name) {
    getEl('delete-confirm-title').textContent = name ? `ลบ${kind} “${name}”?` : `ลบ${kind}นี้?`;
    deleteConfirmMessage.textContent = 'รายการนี้จะหายจากแผนที่ กด Ctrl+Z เพื่อเอากลับได้';
    confirmDeleteBtn.textContent = `ลบ${kind}`;
}
const manageRadiusBtn = getEl('manage-radius-btn'), radiusModal = getEl('radius-modal'), radiusInput = getEl('radius-input');
const radiusColorSelector = getEl('radius-color-selector'), addRadiusBtn = getEl('add-radius-btn'), radiusList = getEl('radius-list');
const closeRadiusModalBtn = getEl('close-radius-modal-btn'), radiusFormTitle = getEl('radius-form-title'), cancelEditRadiusBtn = getEl('cancel-edit-radius-btn');
const colorPickerModal = getEl('color-picker-modal'), confirmColorBtn = getEl('confirm-color-btn'), cancelColorBtn = getEl('cancel-color-btn');
const presetPalette = getEl('preset-palette');
const hexInput = getEl('hex-input'), rInput = getEl('rgb-r-input'), gInput = getEl('rgb-g-input'), bInput = getEl('rgb-b-input');
const hInput = getEl('hsl-h-input'), sInput = getEl('hsl-s-input'), lInput = getEl('hsl-l-input');
const saveProjectBtn = getEl('save-btn'), openProjectBtn = getEl('open-btn'), fileInput = getEl('file-input');
const exportImageBtn = getEl('export-image-btn'), loadingOverlay = getEl('loading-overlay');
const toggleSearchBtn = getEl('toggle-search-btn'), searchInput = getEl('search-input');
const performSearchBtn = getEl('perform-search-btn'), searchStatus = getEl('search-status');
const searchChoices = getEl('search-choices');
const drawPolylineBtn = getEl('draw-polyline-btn'), drawPolygonBtn = getEl('draw-polygon-btn'), drawCircleBtn = getEl('draw-circle-btn');
const drawRectangleBtn = getEl('draw-rectangle-btn'), drawArrowBtn = getEl('draw-arrow-btn'), addTextBtn = getEl('add-text-btn');
const textModal = getEl('text-modal'), textModalTitle = getEl('text-modal-title'), textLabelInput = getEl('text-label-input');
const saveTextBtn = getEl('save-text-btn'), cancelTextBtn = getEl('cancel-text-btn');
const shapeEditModal = getEl('shape-edit-modal');
const shapeColorSelector = getEl('shape-color-selector');
const closeShapeEditBtn = getEl('close-shape-edit-btn');
const textActionsContainer = getEl('text-actions-container'), newTextActionsContainer = getEl('new-text-actions-container');
const rotateTextBtn = getEl('rotate-text-btn'), deleteTextBtn = getEl('delete-text-btn');
const cancelNewTextBtn = getEl('cancel-new-text-btn'), saveNewTextBtn = getEl('save-new-text-btn');
const rotateModal = getEl('rotate-modal'), rotationSlider = getEl('rotation-slider');
const rotationValue = getEl('rotation-value'), closeRotateModalBtn = getEl('close-rotate-modal-btn');
const contextMenu = getEl('context-menu');
const toggleInfoBtn = getEl('toggle-info-btn'), infoModal = getEl('info-modal'), closeInfoBtn = getEl('close-info-btn');


// --- Helper Functions ---
// Escape user/remote text before it is placed into HTML (labels, search results, loaded files).
function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function safeColor(value, fallback = '#3388ff') {
    return /^#[0-9a-f]{3,8}$/i.test(String(value || '')) ? value : fallback;
}

function showToast(message) {
    let toast = getEl('app-toast');
    if (!toast) {
        toast = document.createElement('div');
        toast.id = 'app-toast';
        toast.setAttribute('role', 'status');
        document.body.appendChild(toast);
    }
    toast.textContent = message;
    toast.classList.add('visible');
    clearTimeout(toast._timer);
    toast._timer = setTimeout(() => toast.classList.remove('visible'), 2600);
}

function createMarkerIcon(color) {
    color = safeColor(color, '#2563eb');
    const svg = `<div class="custom-marker-icon"><svg width="25" height="41" viewBox="0 0 25 41" xmlns="http://www.w3.org/2000/svg"><path d="M12.5 0C5.596 0 0 5.596 0 12.5 0 19.404 12.5 41 12.5 41S25 19.404 25 12.5C25 5.596 19.404 0 12.5 0z" fill="${color}"/><circle cx="12.5" cy="12.5" r="4.5" fill="white"/></svg></div>`;
    return L.divIcon({ html: svg, className: '', iconSize: [25, 41], iconAnchor: [12, 41], popupAnchor: [1, -36], tooltipAnchor: [10, -27] });
}

const stationSheet = getEl('station-sheet');
let activePin = null;
function createPopupContent(marker) {
    const title = [marker.code, marker.labelText === marker.code ? '' : marker.labelText].filter(Boolean).join(' · ')
        || SURVEY_TYPES[normalizeType(marker.pointType)].label + ' (ไม่มีชื่อ)';
    const tmcAction = SURVEY_TYPES[normalizeType(marker.pointType)].prefix === 'TMC'
        ? '<button data-pin="tmc"><i aria-hidden="true" class="ph ph-stack"></i>TMC</button>' : '';
    return `<div class="pin-card">
        <div class="pin-name editable-popup-text">${escapeHtml(title)}</div>
        <button class="pin-close" aria-label="ปิดรายละเอียดหมุด" data-pin="close"><i aria-hidden="true" class="ph ph-x"></i></button>
        <div class="pin-actions">
            <button data-pin="edit"><i aria-hidden="true" class="ph ph-pencil-simple"></i>แก้ไข</button>
            <button data-pin="radius"><i aria-hidden="true" class="ph ph-circle-dashed"></i>รัศมี</button>
            ${tmcAction}
        </div>
    </div>`;
}
function clearPinActions(marker) {
    scheduleLabelLinks();
    marker.getElement()?.classList.remove('pin-active');
    marker.getTooltip()?.getElement()?.classList.remove('pin-active-label');
    if (activePin !== marker) return;
    activePin = null;
    stationSheet.hidden = true;
    stationSheet.replaceChildren();
}
let returnToPinDraft = false;
function openRadii(marker) {
    returnToPinDraft = marker === markerToEdit && !pinModal.classList.contains('hidden') && pinFields() !== initialPinFields;
    markerToEdit = marker;
    pinModal.classList.add('hidden');
    resetRadiusForm();
    renderRadiusList();
    radiusModal.classList.remove('hidden');
    radiusInput.focus();
}

function pinAction(event) {
    const action = event.type === 'dblclick' && event.target.closest('.pin-name')
        ? 'edit' : event.target.closest('[data-pin]')?.dataset.pin;
    const marker = activePin;
    if (!action || !marker) return;
    const id = L.stamp(marker);
    marker.closePopup();
    marker.getElement()?.focus({ preventScroll: true });
    if (action === 'edit') startEdit(id);
    if (action === 'radius') openRadii(marker);
    if (action === 'tmc') tmc.forPin(marker);
}
stationSheet.addEventListener('click', pinAction);
stationSheet.addEventListener('dblclick', pinAction);

function showPinActions(marker) {
    if (tmc.placing || routingActive() || !pointPanel.hidden || activeDrawHandler || isAddingText || openInspector() || !exportPanel.classList.contains('hidden')) {
        marker.closePopup();
        return;
    }
    if (quickPinActive) stopQuickPin();
    closeFloatingPanels();
    closeSurveyTools();
    activePin = marker;
    marker.getElement()?.classList.add('pin-active');
    marker.getTooltip()?.getElement()?.classList.add('pin-active-label');
    scheduleLabelLinks();
    const popup = marker.getPopup();
    popup.getElement().onclick = pinAction;
    popup.getElement().ondblclick = pinAction;
    popup.options.autoPan = !compact.matches;
    stationSheet.hidden = !compact.matches;
    if (compact.matches) {
        stationSheet.innerHTML = createPopupContent(marker);
        const p = map.latLngToContainerPoint(marker.getLatLng());
        const top = getEl('finder').getBoundingClientRect().bottom + 56;
        const bottom = stationSheet.getBoundingClientRect().top - 32;
        map.panBy([p.x - map.getSize().x / 2, p.y - (top + bottom) / 2], { animate: false });
    } else {
        stationSheet.replaceChildren();
        popup.update();
    }
}
map.on('resize', () => {
    if (activePin && !document.body.classList.contains('exporting')) showPinActions(activePin);
});

function formatArea(area) {
    const rai = Math.floor(area / 1600);
    const ngan = Math.floor((area % 1600) / 400);
    const wa = ((area % 400) / 4).toFixed(2);
    let text = `<b>${area.toLocaleString(undefined, {maximumFractionDigits: 2})} ตร.ม.</b><br>`;
    if (area >= 4) {
         text += `(${rai} ไร่ ${ngan} งาน ${wa} ตร.วา)`;
    }
    return text;
}

function formatDistance(latlngs) {
    let totalDistance = 0;
    for (let i = 0; i < latlngs.length - 1; i++) {
        totalDistance += map.distance(latlngs[i], latlngs[i + 1]);
    }
    return totalDistance > 1000
        ? `<b>ระยะทาง:</b> ${(totalDistance / 1000).toFixed(2)} กม.`
        : `<b>ระยะทาง:</b> ${totalDistance.toFixed(0)} เมตร`;
}

function confirmAction(title, message, action) {
    const dialog = getEl('action-confirm');
    if (dialog.open) return Promise.resolve(false);
    getEl('action-title').textContent = title;
    getEl('action-message').textContent = message;
    dialog.querySelector('[value=accept]').textContent = action;
    // A native close event is queued and may arrive after the next decision opens.
    return new Promise(resolve => {
        dialog.onsubmit = dialog.oncancel = event => {
            event.preventDefault();
            dialog.onsubmit = dialog.oncancel = null;
            dialog.close();
            resolve(event.submitter?.value === 'accept');
        };
        dialog.showModal();
    });
}

let initialPinFields;
function pinFields() {
    const type = pinTypeSelect.value;
    return JSON.stringify([type, pinLabelInput.value, type === 'general' ? selectedColor : pinCodeInput.value]);
}

async function requestPinClose() {
    if (pinFields() !== initialPinFields &&
        !await confirmAction('ยังไม่ได้บันทึกหมุด', 'หากทิ้งการแก้ไข ข้อมูลหมุดที่เพิ่งกรอกจะหายไป', 'ทิ้งการแก้ไข')) return;
    hideAllModals();
}

window.startEdit = function(markerId) {
    markerToEdit = markers.find(m => L.Util.stamp(m) === markerId);
    if (markerToEdit) {
        markerToEdit.closePopup();
        modalTitle.innerText = "แก้ไขหมุด";
        pinLabelInput.value = markerToEdit.labelText;
        selectedColor = markerToEdit.markerColor;
        markerColorSelector.style.backgroundColor = selectedColor;
        setPinTypeUI(markerToEdit.pointType, markerToEdit.code);
        deletePinBtn.classList.remove('hidden');
        radiusManagementSection.classList.remove('hidden');
        initialPinFields = pinFields();
        pinModal.classList.remove('hidden');
        pinLabelInput.focus();
    }
}

// --- Radius Functions ---
function drawCirclesForMarker(marker) {
    const latlng = marker.getLatLng();
    marker.circleLayerGroup.clearLayers();
    marker.radii.forEach(radius => {
        const ring = L.circle(latlng, {
            renderer: canvasRenderer,
            radius: radius.distance,
            color: safeColor(radius.color),
            fillColor: safeColor(radius.color),
            fillOpacity: 0.2
        }).addTo(marker.circleLayerGroup);
        // Hover shows which pin/ring this is; it is not part of the exported image.
        ring.bindTooltip(`${escapeHtml(displayName(marker) || SURVEY_TYPES[normalizeType(marker.pointType)].label)} · ${radius.distance.toLocaleString()} ม.`, { sticky: true });
    });
}

function renderRadiusList() {
    radiusList.innerHTML = '';
    if (!markerToEdit) return;
    markerToEdit.radii.forEach((radius, index) => {
        const item = document.createElement('div');
        item.dataset.index = index;
        item.className = 'flex items-center justify-between p-2 bg-gray-100 rounded-lg';
        item.innerHTML = `
            <div class="flex items-center space-x-3">
                <button class="w-6 h-6 rounded border border-gray-300" style="background-color: ${safeColor(radius.color)};" aria-label="เลือกสีวงรัศมี ${radius.distance.toLocaleString()} เมตร" data-action="edit-color"></button>
                <span>${radius.distance.toLocaleString()} เมตร</span>
            </div>
            <div class="flex items-center space-x-3">
                <button class="text-blue-600 hover:text-blue-800 font-semibold" aria-label="แก้ไขวงรัศมี ${radius.distance.toLocaleString()} เมตร" data-action="edit">แก้ไข</button>
                <button class="text-red-700 hover:text-red-800 font-semibold" aria-label="ลบวงรัศมี ${radius.distance.toLocaleString()} เมตร" data-action="delete">ลบ</button>
            </div>
        `;
        radiusList.appendChild(item);
    });
}

function resetRadiusForm() {
    radiusToEdit = null;
    radiusInput.value = '';
    newRadiusColor = '#3388ff';
    radiusColorSelector.style.backgroundColor = newRadiusColor;
    radiusFormTitle.innerText = 'เพิ่มวงรัศมีใหม่';
    addRadiusBtn.innerText = 'เพิ่ม';
    cancelEditRadiusBtn.classList.add('hidden');
}

// --- Permanent labels beside pins (code bold + name); hidden with the label toggle ---
// Leaflet 1.9 measures each tooltip immediately after inserting it. Our labels
// always point right, so CSS can centre them without forcing layout per pin.
const PinLabel = L.Tooltip.extend({
    _setPosition(pos) {
        const el = this.getElement();
        el.classList.add('leaflet-tooltip-right');
        L.DomUtil.setPosition(el, pos.add(L.point(this.options.offset)).add(this._getAnchor()));
        // Keep Leaflet's zoom transform and include centring in html2canvas.
        el.style.transform = (L.Browser.any3d ? el.style.transform : '') + ' translateY(-50%)';
    }
});

function refreshMarkerLabel(marker) {
    marker.getElement()?.setAttribute('aria-label', displayName(marker) || SURVEY_TYPES[marker.pointType].label);
    renderPin(marker);
    marker.unbindTooltip();
    const code = marker.code ? `<b>${escapeHtml(marker.code)}</b>` : '';
    const name = marker.labelText ? escapeHtml(marker.labelText) : '';
    if (!code && !name) return;
    const label = new PinLabel({
        permanent: true, direction: 'right', className: marker.pointType === 'tmc_signal' ? 'pin-label tall-pin-label' : 'pin-label', interactive: false,
        offset: labelOffsetFor(marker) || [0, 0]
    });
    marker.bindTooltip(label.setContent(code && name ? `${code} ${name}` : (code || name)));
}

function applyLabelVisibility() {
    map.getContainer().classList.toggle('labels-hidden', !areLabelsVisible);
    scheduleLabelLinks();
    toggleLabelsIcon.innerHTML = areLabelsVisible
        ? `<path stroke-linecap="round" stroke-linejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" /><path stroke-linecap="round" stroke-linejoin="round" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />`
        : `<path stroke-linecap="round" stroke-linejoin="round" d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21" />`;
    toggleLabelsBtn.setAttribute('aria-pressed', String(areLabelsVisible));
}

// --- Point type UI ---
let lastPointType = null;
let autoFilledCode = '';
SURVEY_TYPE_ORDER.forEach(key => {
    const opt = document.createElement('option');
    opt.value = key;
    opt.textContent = SURVEY_TYPES[key].label;
    pinTypeSelect.appendChild(opt);
});

function setPinTypeUI(type, existingCode) {
    type = normalizeType(type);
    pinTypeSelect.value = type;
    const isGeneral = type === 'general';
    pinCodeRow.classList.toggle('hidden', isGeneral);
    pinColorRow.classList.toggle('hidden', !isGeneral);
    if (existingCode !== null && existingCode !== undefined) {
        pinCodeInput.value = existingCode;
        autoFilledCode = '';
    } else {
        autoFilledCode = isGeneral ? '' : nextCode(SURVEY_TYPES[type].prefix, markerToEdit);
        pinCodeInput.value = autoFilledCode;
    }
}

pinTypeSelect.addEventListener('change', () => {
    const type = normalizeType(pinTypeSelect.value);
    const current = pinCodeInput.value.trim();
    // Re-number only when the code is empty or still the one filled in automatically.
    const keep = current && current !== autoFilledCode ? current : null;
    if (markerToEdit && keep === null && markerToEdit.code && SURVEY_TYPES[type].prefix &&
        String(markerToEdit.code).toUpperCase().startsWith(SURVEY_TYPES[type].prefix + '-')) {
        setPinTypeUI(type, markerToEdit.code);
    } else {
        setPinTypeUI(type, keep);
    }
});
pinCodeInput.addEventListener('keyup', e => { if (e.key === 'Enter') { e.preventDefault(); savePinBtn.click(); } });

// --- Modal Logic ---
function showCreateModal(latlng) {
    markerToEdit = null;
    tempPinLatLng = latlng || null;
    modalTitle.innerText = "เพิ่มหมุดใหม่";
    pinLabelInput.value = '';
    radiusManagementSection.classList.add('hidden');
    selectedColor = '#2563eb';
    markerColorSelector.style.backgroundColor = selectedColor;
    setPinTypeUI(lastPointType ?? 'general', null);
    deletePinBtn.classList.add('hidden');
    initialPinFields = pinFields();
    pinModal.classList.remove('hidden');
    pinLabelInput.focus();
}

function hideAllModals() {
    pinModal.classList.add('hidden');
    radiusModal.classList.add('hidden');
    colorPickerModal.classList.add('hidden');
    shapeEditModal.classList.add('hidden');
    deleteConfirmModal.classList.add('hidden');
    textModal.classList.add('hidden');
    rotateModal.classList.add('hidden');
    infoModal.classList.add('hidden');
    markerToEdit = null;
    shapeToEdit = null;
    itemToDelete = null;
    textMarkerToEdit = null;
}

// --- Event Listeners ---
toggleLayersBtn.addEventListener('click', () => {
    layerPanel.classList.toggle('hidden');
    layerPanel.scrollTop = 0;
    surveyTools.scrollTop = 0;
});
toggleToolPanelBtn.addEventListener('click', () => toolPanel.classList.toggle('hidden'));
toggleSearchBtn.addEventListener('click', () => searchInput.value.trim() ? performSearch() : searchInput.focus());

addPinBtn.addEventListener('click', () => showCreateModal());

cancelPinBtn.addEventListener('click', requestPinClose);
toggleInfoBtn.addEventListener('click', () => infoModal.classList.remove('hidden'));
closeInfoBtn.addEventListener('click', () => infoModal.classList.add('hidden'));

savePinBtn.addEventListener('click', function() {
    const labelText = pinLabelInput.value.trim();
    const pointType = normalizeType(pinTypeSelect.value);
    const code = pointType === 'general' ? '' : pinCodeInput.value.trim();
    const markerColor = pointType === 'general' ? selectedColor : SURVEY_TYPES[pointType].color;

    if (markerToEdit) {
        // Editing an existing marker
        if (markerToEdit === searchResultMarker) searchResultMarker = null;
        markerToEdit.labelText = labelText;
        markerToEdit.markerColor = markerColor;
        markerToEdit.pointType = pointType;
        markerToEdit.code = code;
        markerToEdit.setIcon(iconForMarkerData(pointType, markerColor));
        markerToEdit.setPopupContent(createPopupContent(markerToEdit));
        refreshMarkerLabel(markerToEdit);
        drawCirclesForMarker(markerToEdit);
    } else {
        // Creating a new marker
        createMarkerFromData({
            labelText: labelText,
            markerColor: markerColor,
            pointType: pointType,
            code: code,
            latlng: tempPinLatLng || map.getCenter(), // Fallback to map center if no latlng is provided
            radii: []
        });
    }
    lastPointType = pointType;
    hideAllModals();
    updateLegend();
});

// --- Radius Modal Logic ---
manageRadiusBtn.addEventListener('click', () => openRadii(markerToEdit));
closeRadiusModalBtn.addEventListener('click', () => {
    radiusModal.classList.add('hidden');
    if (returnToPinDraft) {
        pinModal.classList.remove('hidden');
        manageRadiusBtn.focus();
    } else markerToEdit = null;
});
cancelEditRadiusBtn.addEventListener('click', resetRadiusForm);

addRadiusBtn.addEventListener('click', () => {
    const distance = parseFloat(radiusInput.value);
    if (!markerToEdit || !(distance > 0)) {
        showToast('กรุณาใส่ระยะรัศมีมากกว่า 0 เมตร');
        return;
    }

    if (markerToEdit === searchResultMarker) searchResultMarker = null;
    if (radiusToEdit) {
        radiusToEdit.distance = distance;
        radiusToEdit.color = newRadiusColor;
    } else {
        markerToEdit.radii.push({ id: Date.now(), distance: distance, color: newRadiusColor });
    }
    drawCirclesForMarker(markerToEdit);
    renderRadiusList();
    resetRadiusForm();
});

radiusList.addEventListener('click', (e) => {
    const button = e.target.closest('button');
    if (!button) return;
    const action = button.dataset.action;
    // Imported projects can have missing or repeated ring IDs.
    const index = Number(button.closest('[data-index]').dataset.index);
    const radius = markerToEdit.radii[index];
    if (!radius) return;

    if (action === 'delete') {
        if (radius === radiusToEdit) resetRadiusForm();
        markerToEdit.radii.splice(index, 1);
        drawCirclesForMarker(markerToEdit);
        renderRadiusList();
    } else if (action === 'edit') {
        radiusToEdit = radius;
        radiusInput.value = radius.distance;
        newRadiusColor = radius.color;
        radiusColorSelector.style.backgroundColor = newRadiusColor;
        radiusFormTitle.innerText = 'แก้ไขวงรัศมี';
        addRadiusBtn.innerText = 'บันทึก';
        cancelEditRadiusBtn.classList.remove('hidden');
        radiusInput.focus();
    } else if (action === 'edit-color') {
        showColorPicker(radius.color, { type: 'edit-radius', radius });
    }
});

// --- Deletion Logic ---
deletePinBtn.addEventListener('click', () => {
    if (markerToEdit) {
        itemToDelete = { type: 'marker', marker: markerToEdit };
        setDeleteConfirm('หมุด', displayName(markerToEdit));
        deleteConfirmModal.classList.remove('hidden');
    }
});
cancelDeleteBtn.addEventListener('click', () => {
    itemToDelete = null;
    deleteConfirmModal.classList.add('hidden');
});
confirmDeleteBtn.addEventListener('click', () => {
    if (!itemToDelete) return;

    if (itemToDelete.type === 'marker') {
        const marker = itemToDelete.marker;
        if (marker === searchResultMarker) searchResultMarker = null;
        map.removeLayer(marker.circleLayerGroup);
        map.removeLayer(marker);
        const index = markers.findIndex(m => L.Util.stamp(m) === L.Util.stamp(marker));
        if (index > -1) markers.splice(index, 1);
        updateLegend();
    } else if (itemToDelete.type === 'shape') {
        drawnItems.removeLayer(itemToDelete.layer);
        updateLegend();
    }
    hideAllModals();
});

deleteAllBtn.addEventListener('click', () => { 
    if (markers.length > 0 || drawnItems.getLayers().length > 0 || flows.length || tmc.count || study.hasData()) {
        const shapeCount = drawnItems.getLayers().length;
        getEl('delete-all-message').textContent =
            `หมุด ${markers.length} จุด และรูปทรง/ข้อความ ${shapeCount} รายการ` +
            (flows.length ? ` รวมข้อมูลปริมาณรถ ${flows.length} แถว` : '') +
            (tmc.count ? ` และแผนภาพ TMC ${tmc.count} ทางแยก` : '') +
            (study.hasData() ? ' รวมทุกสถานการณ์ มุมมอง และผังซ้อน' : '') +
            ' จะหายจากแผนที่ กด Ctrl+Z เพื่อเอากลับได้';
        deleteAllConfirmModal.classList.remove('hidden');
    }
});
cancelDeleteAllBtn.addEventListener('click', () => deleteAllConfirmModal.classList.add('hidden'));

function clearMap() {
    clearSearchResults();
    searchResultMarker = null;
    resetSurveyState();
     markers.forEach(marker => {
        map.removeLayer(marker.circleLayerGroup);
        map.removeLayer(marker);
    });
    markers.length = 0;
    drawnItems.clearLayers();
    updateLegend();
}
confirmDeleteAllBtn.addEventListener('click', () => {
    showFiles(false);
    clearMap();
    deleteAllConfirmModal.classList.add('hidden');
});

pinLabelInput.addEventListener('keyup', e => { if (e.key === 'Enter') { e.preventDefault(); savePinBtn.click(); } });
pinLabelInput.placeholder = 'เช่น แยกปทุมวัน';

toggleLabelsBtn.addEventListener('click', () => {
    areLabelsVisible = !areLabelsVisible;
    applyLabelVisibility();
});

// --- Color Picker Logic ---
function showColorPicker(initialColor, target) {
    colorPickerTarget = target;
    colorPickerInstance.color.set(initialColor);
    updateInputs(colorPickerInstance.color);
    colorPickerModal.classList.remove('hidden');
}
markerColorSelector.addEventListener('click', () => showColorPicker(selectedColor, { type: 'marker' }));
radiusColorSelector.addEventListener('click', () => showColorPicker(newRadiusColor, { type: 'new-radius' }));
shapeColorSelector.addEventListener('click', () => {
    let initialColor = '#3388ff'; // A default fallback color
    if (shapeToEdit) {
        if (shapeToEdit.isArrow) {
            const line = shapeToEdit.getLayers().find(l => l instanceof L.Polyline);
            if (line) {
                initialColor = line.options.color;
            }
        } else {
            initialColor = shapeToEdit.options.color;
        }
    }
    showColorPicker(initialColor, { type: 'shape' });
});

cancelColorBtn.addEventListener('click', () => colorPickerModal.classList.add('hidden'));
confirmColorBtn.addEventListener('click', () => {
    const newColor = colorPickerInstance.color.hexString;
    if (colorPickerTarget.type === 'marker') {
        selectedColor = newColor;
        markerColorSelector.style.backgroundColor = newColor;
    } else if (colorPickerTarget.type === 'new-radius') {
        newRadiusColor = newColor;
        radiusColorSelector.style.backgroundColor = newColor;
    } else if (colorPickerTarget.type === 'edit-radius') {
        const { radius } = colorPickerTarget;
        radius.color = newColor;
        if (radius === radiusToEdit) {
            newRadiusColor = newColor;
            radiusColorSelector.style.backgroundColor = newColor;
        }
        renderRadiusList();
        drawCirclesForMarker(markerToEdit);
    } else if (colorPickerTarget.type === 'shape' && shapeToEdit) {
        if (shapeToEdit.isArrow) {
            const line = shapeToEdit.getLayers().find(l => l instanceof L.Polyline);
            const head = shapeToEdit.getLayers().find(l => l instanceof L.Marker);
            line.setStyle({ color: newColor });
            const newIcon = L.divIcon({
                className: 'arrow-head',
                html: head.getIcon().options.html.replace(/fill="[^"]*"/, `fill="${newColor}"`),
                iconSize: [24, 24],
                iconAnchor: [12, 12]
            });
            head.setIcon(newIcon);
        } else {
            shapeToEdit.setStyle({ color: newColor, fillColor: newColor });
            if (routingCaption(shapeToEdit)) updateLegend();
        }
        shapeColorSelector.style.backgroundColor = newColor;
    }
    colorPickerModal.classList.add('hidden');
});

// --- Shape Edit Modal Logic ---
closeShapeEditBtn.addEventListener('click', hideAllModals);

function openShapeEditModal(layer) {
    shapeToEdit = layer;
    if (layer.isArrow) {
        const line = layer.getLayers().find(l => l instanceof L.Polyline);
        shapeColorSelector.style.backgroundColor = line.options.color;
    } else {
        shapeColorSelector.style.backgroundColor = layer.options.color;
    }
    shapeEditModal.classList.remove('hidden');
}

// --- Popup Content and Interaction ---
window.openShapeColorEditorById = function(layerId) {
    const layer = drawnItems.getLayer(layerId);
    if (layer) {
        map.closePopup();
        openShapeEditModal(layer);
    }
}

window.toggleShapeEditById = function(layerId) {
    const layer = drawnItems.getLayer(layerId);
    if (!layer) return;

    const targetLayer = layer.isArrow ? layer.getLayers().find(l => l instanceof L.Polyline) : layer;
    if (!targetLayer || !targetLayer.editing) return;
    
    layer.closePopup();

    if (targetLayer.editing.enabled()) {
        targetLayer.editing.disable();
    } else {
        drawnItems.eachLayer(l => {
            const tl = l.isArrow ? l.getLayers().find(i => i instanceof L.Polyline) : l;
            if (tl && tl.editing && tl.editing.enabled()) {
                tl.editing.disable();
            }
        });
        targetLayer.editing.enable();
    }
}

window.confirmDeleteShapeById = function(layerId) {
    const layer = drawnItems.getLayer(layerId);
    if (layer) {
        itemToDelete = { type: 'shape', layer: layer };
        setDeleteConfirm(shapeKindLabel(layer), '');
        map.closePopup();
        deleteConfirmModal.classList.remove('hidden');
    }
}

function createShapePopupContent(layer) {
    const layerId = L.Util.stamp(layer);
    let mainContent = '';
    let targetLayer = layer.isArrow ? layer.getLayers().find(l => l instanceof L.Polyline) : layer;

    if (targetLayer instanceof L.Polygon) {
        const [boundary, ...holes] = targetLayer.getLatLngs();
        const area = holes.reduce((total, ring) => total - L.GeometryUtil.geodesicArea(ring),
            L.GeometryUtil.geodesicArea(boundary));
        mainContent = formatArea(area);
    } else if (targetLayer instanceof L.Polyline) {
        mainContent = formatDistance(targetLayer.getLatLngs());
    } else if (targetLayer instanceof L.Circle) {
        const radius = targetLayer.getRadius();
        const area = Math.PI * Math.pow(radius, 2);
        mainContent = `<b>รัศมี:</b> ${radius.toFixed(2)} ม.<br>${formatArea(area)}`;
    }

    const caption = routingCaption(targetLayer);
    if (caption) mainContent = escapeHtml(caption) + (targetLayer instanceof L.Polygon ? '<br>' + mainContent : '');
    const isEditing = targetLayer.editing && targetLayer.editing.enabled();
    const editButtonSVG = isEditing
        ? `<svg xmlns="http://www.w3.org/2000/svg" class="h-5 w-5 text-green-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7" /></svg>`
        : `<svg xmlns="http://www.w3.org/2000/svg" class="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.5L16.732 3.732z" /></svg>`;
    const editButtonTitle = isEditing ? 'บันทึกการแก้ไข' : 'แก้ไขรูปทรง';

    return `
        <div class="space-y-2">
            <div>${mainContent}</div>
            <hr class="my-1 border-t border-gray-200">
            <div class="shape-actions">
                <button class="hover:bg-gray-200 text-gray-600" title="${editButtonTitle}" onclick="toggleShapeEditById(${layerId})">
                    ${editButtonSVG}${isEditing ? 'บันทึก' : 'แก้รูปทรง'}
                </button>
                <button class="hover:bg-gray-200 text-blue-700" title="แก้ไขสี" onclick="openShapeColorEditorById(${layerId})">
                    <i aria-hidden="true" class="ph ph-palette"></i>เปลี่ยนสี
                </button>
                <button class="hover:bg-gray-200 text-red-700" title="ลบรูปทรง" onclick="confirmDeleteShapeById(${layerId})">
                    <i aria-hidden="true" class="ph ph-trash"></i>ลบ
                </button>
            </div>
        </div>
    `;
}

function bindShapePopup(layer) {
    layer.unbindPopup();
    layer.bindPopup(() => createShapePopupContent(layer), {
        autoClose: true,
        closeOnClick: true
    });

    const targetLayer = layer.isArrow ? layer.getLayers().find(l => l instanceof L.Polyline) : layer;

    targetLayer.off('click');
    targetLayer.on('click', function(e) {
        L.DomEvent.stop(e);
        if (layer.isPopupOpen()) {
            layer.closePopup();
        } else {
            layer.openPopup(e.latlng);
        }
    });
    
    if (targetLayer.editing) {
        targetLayer.on('edit:enabled', function () {
            layer.closePopup();
            if (this instanceof L.Circle) {
                this._editTooltip = L.tooltip({ permanent: true, className: 'leaflet-draw-tooltip' }).addTo(map);
                
                this._updateTooltipOnMove = (e) => {
                    const latlng = e.latlng;
                    const center = this.getLatLng();
                    const radius = center.distanceTo(latlng);
                    this._editTooltip.setLatLng(latlng).setContent(`รัศมี: ${radius.toFixed(2)} ม.`);
                };
                
                map.on('mousemove', this._updateTooltipOnMove);
            }
            if(layer.getPopup()){
                layer.setPopupContent(createShapePopupContent(layer));
            }
        });

        targetLayer.on('edit', function() {
            if (routingCaption(targetLayer)) {
                delete targetLayer.feature.properties.mapToolsRoute;
                targetLayer.unbindTooltip();
                updateLegend();
            }
            if (layer.isPopupOpen()) {
                layer.setPopupContent(createShapePopupContent(layer));
            }
            if (layer.isArrow) {
                // Update arrowhead position and rotation
                const line = layer.getLayers().find(l => l instanceof L.Polyline);
                const head = layer.getLayers().find(l => l instanceof L.Marker);
                const latlngs = line.getLatLngs();
                if (latlngs.length < 2) return;
                
                head.setLatLng(latlngs[latlngs.length - 1]);
                const p1 = map.latLngToContainerPoint(latlngs[latlngs.length - 2]);
                const p2 = map.latLngToContainerPoint(latlngs[latlngs.length - 1]);
                const angle = Math.atan2(p2.y - p1.y, p2.x - p1.x) * 180 / Math.PI;
                head.setIcon(arrowHeadIcon(line.options.color, angle));
            }
        });

        targetLayer.on('edit:disabled', function () {
            if (this._editTooltip) {
                map.removeLayer(this._editTooltip);
                this._editTooltip = null;
            }
            if (this._updateTooltipOnMove) {
                map.off('mousemove', this._updateTooltipOnMove);
                this._updateTooltipOnMove = null;
            }
            layer.bindPopup(() => createShapePopupContent(layer));
        });
    }
}

// --- Context Menu Logic ---
function showContextMenu(point, menuItems) {
    contextMenu.innerHTML = '';
    menuItems.forEach(item => {
        if (item.isSeparator) {
            contextMenu.appendChild(document.createElement('hr'));
        } else if (item.isInfo) {
            const div = document.createElement('div');
            div.className = 'info-item';
            div.innerHTML = item.text;
            if (item.copyText) {
                div.classList.add('copyable');
                div.title = 'คลิกเพื่อคัดลอกพิกัด';
                div.onclick = () => {
                    const done = () => showToast(`คัดลอกพิกัดแล้ว: ${item.copyText}`);
                    if (navigator.clipboard) {
                        navigator.clipboard.writeText(item.copyText).then(done, () => showToast(item.copyText));
                    } else {
                        showToast(item.copyText);
                    }
                    hideContextMenu();
                };
            }
            contextMenu.appendChild(div);
        } else {
            const link = document.createElement('a');
            link.innerText = item.text;
            link.onclick = () => {
                hideContextMenu();
                item.callback();
            };
            contextMenu.appendChild(link);
        }
    });

    contextMenu.classList.remove('hidden');
    positionContextMenu(point);
}

function positionContextMenu(point) {
    contextMenu.style.left = `${point.x}px`;
    contextMenu.style.top = `${point.y}px`;
    // Keep the menu inside the viewport near screen edges.
    const rect = contextMenu.getBoundingClientRect();
    if (rect.right > window.innerWidth - 8) contextMenu.style.left = `${Math.max(8, point.x - rect.width)}px`;
    if (rect.bottom > window.innerHeight - 8) contextMenu.style.top = `${Math.max(8, point.y - rect.height)}px`;
}

function hideContextMenu() {
    contextMenu.classList.add('hidden');
}

map.on('click', hideContextMenu);
map.on('contextmenu', function(e) {
    e.originalEvent.preventDefault();
    hideAllModals();
    
    const lat = e.latlng.lat.toFixed(6);
    const lon = e.latlng.lng.toFixed(6);

    const menuItems = [
        { text: 'เพิ่มหมุดที่นี่', callback: () => showCreateModal(e.latlng) },
        { isSeparator: true },
        { text: `พิกัด: ${lat}, ${lon} <span class="copy-hint">(คลิกเพื่อคัดลอก)</span>`, isInfo: true, copyText: `${lat}, ${lon}` },
        { isInfo: true, text: '<button type="button" class="lookup-address">ค้นหาที่อยู่' +
            '<span>ส่งพิกัดนี้ไปยัง Nominatim</span></button><div role="status"></div>' }
    ];

    showContextMenu(e.containerPoint, menuItems);

    // Keep coordinates local until the user requests this particular address.
    const lookup = contextMenu.querySelector('.lookup-address');
    const status = contextMenu.querySelector('[role=status]');
    lookup.onclick = async () => {
        lookup.disabled = true;
        status.textContent = 'กำลังค้นหาที่อยู่…';
        positionContextMenu(e.containerPoint);
        try {
            const response = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lon}&accept-language=th`);
            if (!response.ok) throw Error('Address lookup failed');
            const data = await response.json();
            status.textContent = data.display_name || 'ไม่พบข้อมูลที่อยู่';
            lookup.remove();
        } catch {
            status.textContent = 'ค้นหาที่อยู่ไม่สำเร็จ ลองอีกครั้งได้';
            lookup.disabled = false;
        }
        // A later right click replaces both elements. Never move the new menu.
        if (status.isConnected && !contextMenu.classList.contains('hidden')) positionContextMenu(e.containerPoint);
    };
});

function editTextLabel(layer) {
    textMarkerToEdit = layer;
    textModalTitle.innerText = "แก้ไขข้อความ";
    textLabelInput.value = layer.labelText;
    textActionsContainer.classList.remove('hidden');
    newTextActionsContainer.classList.add('hidden');
    textModal.classList.remove('hidden');
    textLabelInput.focus();
}

function addLayerContextMenu(layer) {
    layer.on('contextmenu', function(e) {
        activePin?.closePopup();
        L.DomEvent.stop(e);
        hideContextMenu();
        const menuItems = [];
        const layerId = L.Util.stamp(layer);

        if (layer.isTextLabel) {
            menuItems.push({ text: 'แก้ไขข้อความ', callback: () => editTextLabel(layer) });
            menuItems.push({ text: 'หมุนข้อความ', callback: () => {
                textMarkerToEdit = layer;
                rotationSlider.value = layer.rotation || 0;
                rotationValue.innerText = `${rotationSlider.value}°`;
                rotateModal.classList.remove('hidden');
            }});
            menuItems.push({ isSeparator: true });
            menuItems.push({ text: 'ลบข้อความ', callback: () => confirmDeleteShapeById(layerId) });
        } else if (layer.isArrow) {
            menuItems.push({ text: 'แก้ไขรูปทรง', callback: () => toggleShapeEditById(layerId) });
            menuItems.push({ text: 'แก้ไขสี', callback: () => openShapeColorEditorById(layerId) });
            menuItems.push({ isSeparator: true });
            menuItems.push({ text: 'ลบลูกศร', callback: () => confirmDeleteShapeById(layerId) });
        } else if (layer instanceof L.Marker) {
            menuItems.push({ text: 'แก้ไขหมุด', callback: () => startEdit(layerId) });
            menuItems.push({ text: 'จัดการรัศมี', callback: () => openRadii(layer) });
            menuItems.push({ isSeparator: true });
            menuItems.push({ text: 'ลบหมุด', callback: () => {
                itemToDelete = { type: 'marker', marker: layer };
                setDeleteConfirm('หมุด', displayName(layer));
                deleteConfirmModal.classList.remove('hidden');
            }});
        } else { // Other shapes
            menuItems.push({ text: 'แก้ไขรูปทรง', callback: () => toggleShapeEditById(layerId) });
            menuItems.push({ text: 'แก้ไขสี', callback: () => openShapeColorEditorById(layerId) });
            menuItems.push({ isSeparator: true });
            menuItems.push({ text: 'ลบรูปทรง', callback: () => confirmDeleteShapeById(layerId) });
        }
        showContextMenu(e.containerPoint, menuItems);
    });
}


// --- Save/Load/Export Logic ---
function validPinId(id) {
    return typeof id === 'string' && /^[a-zA-Z0-9-]{1,80}$/.test(id);
}

function createMarkerFromData(data) {
    const pointType = normalizeType(data.pointType);
    const newMarker = L.marker(data.latlng, { draggable: true, icon: iconForMarkerData(pointType, data.markerColor) }).addTo(map);
    newMarker.labelText = data.labelText;
    newMarker.markerColor = data.markerColor;
    newMarker.pointType = pointType;
    newMarker.pinId = data.pinId;
    newMarker.code = pointType === 'general' ? '' : String(data.code || '');
    newMarker.radii = data.radii || [];
    newMarker.labelOffset = pixelOffset(data.labelOffset);
    newMarker.labelLocked = !!newMarker.labelOffset && data.labelLocked === true;
    newMarker.pinOffset = pixelOffset(data.pinOffset);
    newMarker.on('tooltipopen', event => enableLabelDrag(newMarker, event.tooltip));
    newMarker.on('add', () => {
        newMarker.getElement()?.setAttribute('aria-label', displayName(newMarker) || SURVEY_TYPES[newMarker.pointType].label);
        renderPin(newMarker);
    });
    newMarker.on('dragend', renderTraffic);
    newMarker.on('dragend', refreshLegendArea);
    newMarker.circleLayerGroup = L.layerGroup().addTo(map);
    newMarker.bindPopup(createPopupContent(newMarker), {
        className: 'pin-popup', autoClose: true, closeButton: false, closeOnClick: true,
        autoPan: false, autoPanPaddingTopLeft: [22, 102], autoPanPaddingBottomRight: [22, 110], maxWidth: 352
    });
    newMarker.on('popupopen', () => showPinActions(newMarker));
    newMarker.on('popupclose', () => clearPinActions(newMarker));
    refreshMarkerLabel(newMarker);
    if (document.getElementById('empty-hint')) updateEmptyState();
    
    newMarker.on('dragstart', () => {
        if (historyTimer !== null) recordHistory();
        if (newMarker === searchResultMarker) searchResultMarker = null;
        newMarker.closePopup();
        tmc.followPin(newMarker);
    });
    newMarker.on('drag', e => drawCirclesForMarker(e.target));
    
    addLayerContextMenu(newMarker);
    newMarker.on('click', () => {
        if (tmc.placing) {
            newMarker.closePopup();
            tmc.forPin(newMarker);
            return;
        }
        if (routingActive()) {
            newMarker.closePopup();
            appendStop(newMarker.getLatLng(), displayName(newMarker));
            return;
        }
        if (pointPanel.hidden) return;
        if (!getEl('point-' + L.stamp(newMarker))) {
            pointQuery.value = pointFilter.value = '';
            renderPoints();
        }
        selectPoint(newMarker);
    });
    drawCirclesForMarker(newMarker);
    markers.push(newMarker);
    syncPinLayer(newMarker);
    return newMarker;
}

// --- Shape factories (shared by drawing, opening files and autosave restore) ---
function arrowHeadIcon(color, angle) {
    return L.divIcon({
        className: 'arrow-head',
        html: `<div style="transform: rotate(${angle + 90}deg); transform-origin: center center;">
                   <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="${safeColor(color, '#10b981')}" width="24px" height="24px">
                       <path d="M0 0h24v24H0z" fill="none"/><path d="M12 2L4.5 20.29l.71.71L12 18l6.79 3 .71-.71z"/>
                   </svg>
               </div>`,
        iconSize: [24, 24],
        iconAnchor: [12, 12]
    });
}

function createArrowFromLine(line) {
    const latlngs = line.getLatLngs();
    const p1 = map.latLngToContainerPoint(latlngs[latlngs.length - 2]);
    const p2 = map.latLngToContainerPoint(latlngs[latlngs.length - 1]);
    const angle = Math.atan2(p2.y - p1.y, p2.x - p1.x) * 180 / Math.PI;
    const arrowMarker = L.marker(latlngs[latlngs.length - 1], { icon: arrowHeadIcon(line.options.color, angle) });
    const arrowGroup = L.featureGroup([line, arrowMarker]).addTo(drawnItems);
    arrowGroup.isArrow = true;
    addLayerContextMenu(arrowGroup);
    bindShapePopup(arrowGroup);
    return arrowGroup;
}

function textLabelIcon(text, rotation) {
    return L.divIcon({
        className: 'text-label-icon',
        html: `<div style="transform: rotate(${Number(rotation) || 0}deg);">${escapeHtml(text)}</div>`
    });
}

function createTextLabel(latlng, text, rotation = 0) {
    const textMarker = L.marker(latlng, { icon: textLabelIcon(text, rotation), draggable: true }).addTo(drawnItems);
    textMarker.isTextLabel = true;
    textMarker.labelText = text;
    textMarker.rotation = Number(rotation) || 0;
    addLayerContextMenu(textMarker);
    textMarker.on('dblclick', e => {
        L.DomEvent.stop(e.originalEvent);
        editTextLabel(textMarker);
    });
    textMarker.on('click', e => {
        if (e.originalEvent.detail === 0 || matchMedia('(max-width: 700px), (pointer: coarse)').matches) {
            editTextLabel(textMarker);
        }
    });
    return textMarker;
}

function addShapeLayer(layer) {
    decorateRoutingLayer(layer);
    drawnItems.addLayer(layer);
    addLayerContextMenu(layer);
    bindShapePopup(layer);
    return layer;
}

// --- Project serialisation ---
// Format version 2 keeps every feature type (pins + radii, text + rotation, arrows,
// circles, lines, polygons/rectangles). "drawnShapes" stays as plain GeoJSON for GIS use
// and for files written by the original version, which are still accepted on open.
const PROJECT_FORMAT_VERSION = 2;
const AUTOSAVE_KEY = 'map-tools-classic:autosave';

function latLngPlain(ll) { return { lat: ll.lat, lng: ll.lng }; }

// Layout flags can be added by dragging, alignment or a loaded view. Keep
// the same JSON key order after a temporary frame rebuilds the markers.
function projectDiagram(row) {
    if (!row.positionLocked && !row.layoutLocked) return row;
    const { positionLocked, layoutLocked, ...data } = row;
    if (positionLocked) data.positionLocked = true;
    if (layoutLocked) data.layoutLocked = true;
    return data;
}

function serializeProject() {
    const tmcColors = tmc.colors;
    const shapes = [];
    drawnItems.eachLayer(layer => {
        if (layer.isTextLabel) {
            shapes.push({ kind: 'text', latlng: latLngPlain(layer.getLatLng()), text: layer.labelText, rotation: Number(layer.rotation) || 0 });
        } else if (layer.isArrow) {
            const line = layer.getLayers().find(l => l instanceof L.Polyline);
            if (line) shapes.push({ kind: 'arrow', latlngs: line.getLatLngs().map(latLngPlain), color: line.options.color });
        } else if (layer instanceof L.Circle) {
            shapes.push({ kind: 'circle', center: latLngPlain(layer.getLatLng()), radius: layer.getRadius(), color: layer.options.color, fillColor: layer.options.fillColor });
        } else if (layer instanceof L.Polyline) {
            shapes.push({ kind: 'geojson', feature: layer.toGeoJSON(), style: { color: layer.options.color, fillColor: layer.options.fillColor } });
        }
    });

    return {
        app: 'map-tools-classic',
        version: PROJECT_FORMAT_VERSION,
        survey: { hidden: exportLayout?.hidden ?? [...hiddenLayers], locked: pinsLocked, flows, period: flowPeriod.value, mode: flowMode.value,
            layout: { ...mapLayout },
            ...(legendLayout && { legendLayout }),
            roads: [...flowRoads], tmc: (exportLayout?.rows ?? tmc.serialize()).map(projectDiagram), ...(tmcColors && { tmcColors }), ...study.serialize() },
        savedAt: new Date().toISOString(),
        view: { center: latLngPlain(map.getCenter()), zoom: map.getZoom() },
        markers: markers.map(marker => ({
            labelText: marker.labelText,
            ...(marker === searchResultMarker && canReplaceSearchPin(marker) && { searchResult: true }),
            markerColor: marker.markerColor,
            pointType: marker.pointType || 'general',
            ...(marker.pinId && { pinId: marker.pinId }),
            code: marker.code || '',
            labelOffset: marker.labelOffset,
            ...(marker.labelLocked && { labelLocked: true }),
            pinOffset: marker.pinOffset,
            latlng: latLngPlain(marker.getLatLng()),
            radii: marker.radii
        })),
        shapes,
        drawnShapes: drawnItems.toGeoJSON()
    };
}

function loadShapesV2(shapes) {
    shapes.forEach(shape => {
        try {
            if (shape.kind === 'text') {
                createTextLabel(shape.latlng, String(shape.text ?? ''), shape.rotation);
            } else if (shape.kind === 'arrow' && Array.isArray(shape.latlngs) && shape.latlngs.length >= 2) {
                const line = L.polyline(shape.latlngs, { color: safeColor(shape.color, '#10b981'), weight: 3 });
                createArrowFromLine(line);
            } else if (shape.kind === 'circle') {
                const color = safeColor(shape.color, '#f59e0b');
                addShapeLayer(L.circle(shape.center, { radius: Number(shape.radius) || 0, color, fillColor: safeColor(shape.fillColor, color), weight: 4 }));
            } else if (shape.kind === 'geojson' && shape.feature) {
                const style = { weight: 4, ...(shape.style || {}) };
                style.color = safeColor(style.color);
                style.fillColor = safeColor(style.fillColor, style.color);
                L.geoJSON(shape.feature, { style: () => style }).eachLayer(addShapeLayer);
            }
        } catch (err) {
            console.warn('Skipped an unreadable shape', shape, err);
        }
    });
}

function loadShapesLegacy(drawnShapes) {
    // Original files flatten an arrow into a LineString plus a bare Point at its last vertex.
    // Re-pair them so arrows come back as arrows instead of stray text labels.
    const features = (drawnShapes && drawnShapes.features) || [];
    const sameCoord = (a, b) => Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9;
    const arrowHeads = new Set();
    const arrowLines = new Set();
    features.forEach(pt => {
        if (!pt.geometry || pt.geometry.type !== 'Point' || (pt.properties && pt.properties.radius)) return;
        const line = features.find(f => f.geometry && f.geometry.type === 'LineString' && !arrowLines.has(f)
            && sameCoord(f.geometry.coordinates[f.geometry.coordinates.length - 1], pt.geometry.coordinates));
        if (line) { arrowHeads.add(pt); arrowLines.add(line); }
    });
    arrowLines.forEach(f => {
        const latlngs = f.geometry.coordinates.map(c => [c[1], c[0]]);
        const color = safeColor(f.properties && f.properties.style && f.properties.style.color, '#10b981');
        createArrowFromLine(L.polyline(latlngs, { color, weight: 3 }));
    });
    const rest = features.filter(f => !arrowHeads.has(f) && !arrowLines.has(f));

    L.geoJSON({ type: 'FeatureCollection', features: rest }, {
        style: function (feature) {
            const defaultStyle = {
                color: feature.geometry.type === 'Polygon' ? '#f06eaa' : '#3388ff',
                weight: 4
            };
            return { ...defaultStyle, ...(feature.properties && feature.properties.style) };
        },
        pointToLayer: function(feature, latlng) {
            if (feature.properties && feature.properties.radius) {
                return L.circle(latlng, feature.properties.radius, feature.properties.style);
            }
            return L.marker(latlng);
        },
        onEachFeature: function (feature, layer) {
            if (layer instanceof L.Marker) {
                // Original files stored text labels as bare points without their text.
                createTextLabel(layer.getLatLng(), (feature.properties && feature.properties.text) || 'ข้อความ');
                return;
            }
            addShapeLayer(layer);
        }
    });
}

function loadProject(data, { fitView = false } = {}) {
    if (exportLayout) closeExportPanel();
    clearMap();
    restoreSurveyState(data.survey);
    if (Array.isArray(data.markers)) {
        const pinIds = new Set(), duplicates = new Set();
        let resultCount = 0;
        for (const { pinId, searchResult } of data.markers) {
            if (searchResult === true) resultCount++;
            if (pinIds.has(pinId)) duplicates.add(pinId);
            if (validPinId(pinId)) pinIds.add(pinId);
        }
        data.markers.forEach(markerData => {
            const marker = createMarkerFromData({
                pinId: pinIds.has(markerData.pinId) && !duplicates.has(markerData.pinId) ? markerData.pinId : undefined,
                labelText: String(markerData.labelText ?? ''),
                markerColor: safeColor(markerData.markerColor, '#2563eb'),
                pointType: normalizeType(markerData.pointType),
                code: String(markerData.code ?? ''),
                labelOffset: markerData.labelOffset,
                labelLocked: markerData.labelLocked,
                pinOffset: markerData.pinOffset,
                latlng: markerData.latlng,
                radii: Array.isArray(markerData.radii)
                    ? markerData.radii.filter(r => Number(r.distance) > 0).map(r => ({ id: r.id, distance: Number(r.distance), color: safeColor(r.color) }))
                    : []
            });
            // Never guess which pin to replace in legacy or ambiguous files.
            if (resultCount === 1 && markerData.searchResult === true && canReplaceSearchPin(marker)) {
                searchResultMarker = marker;
            }
        });
    }
    if (Array.isArray(data.shapes)) {
        loadShapesV2(data.shapes);
    } else if (data.drawnShapes) {
        loadShapesLegacy(data.drawnShapes);
    }
    updateLegend();
    if (fitView && data.view && data.view.center) {
        // Finish restoration before the next user command can change the view.
        map.setView(data.view.center, data.view.zoom ?? map.getZoom(), { animate: false, reset: true });
    } else if (fitView) {
        const bounds = L.latLngBounds([]);
        markers.forEach(m => bounds.extend(m.getLatLng()));
        for (const item of tmc.serialize()) bounds.extend(item.point);
        if (planOverlay.data) bounds.extend([planOverlay.data.nw, planOverlay.data.se]);
        drawnItems.eachLayer(l => { if (l.getBounds) bounds.extend(l.getBounds()); else if (l.getLatLng) bounds.extend(l.getLatLng()); });
        if (bounds.isValid()) map.fitBounds(bounds, { padding: [40, 40], maxZoom: 17, animate: false });
    }
    cancelAnimationFrame(zoomLayoutFrame);
}

// File imports and browser recovery share the same boundary. Internal undo
// snapshots are trusted and need neither external format checks nor a backup.
function openSavedProject(data) {
    const legacy = data?.drawnShapes;
    const survey = data?.survey;
    const collections = [data?.markers, data?.shapes, legacy?.features, survey?.tmc, survey?.flows].filter(Array.isArray);
    // A lone empty array in unrelated JSON is not a blank project. Original
    // files paired markers with drawnShapes, before the app signature existed.
    const recognizable = data?.app === 'map-tools-classic' || collections.some(rows => rows.length) ||
        (Array.isArray(data?.markers) && (Array.isArray(data.shapes) || Array.isArray(legacy?.features) || survey?.layout));
    const validPoint = point => {
        const ll = L.latLng(point);
        return Number.isFinite(ll?.lat) && Math.abs(ll.lat) <= 90 && Number.isFinite(ll.lng);
    };
    if (!recognizable || data.type === 'FeatureCollection' || data.type === 'Feature' ||
        (data.app != null && data.app !== 'map-tools-classic') ||
        data.version > PROJECT_FORMAT_VERSION ||
        !collections.length ||
        [data.markers, data.shapes, survey?.tmc, survey?.flows].some(rows => rows !== undefined && !Array.isArray(rows)) ||
        (!data.shapes && legacy && !Array.isArray(legacy.features)) ||
        data.markers?.some(m => !validPoint(m?.latlng)) ||
        (data.view?.center && !validPoint(data.view.center))) {
        throw new Error('Unrecognized or invalid map project');
    }

    const previous = serializeProject();
    try {
        loadProject(data, { fitView: true });
        // The layer loaders may skip malformed entries. Never replace an
        // existing project or its autosave with a silently truncated version.
        if ((data.shapes && drawnItems.getLayers().length !== data.shapes.length) ||
            (survey?.tmc && tmc.count !== survey.tmc.length) ||
            (survey?.plan != null && !planOverlay.data) ||
            (survey?.flows && flows.length !== survey.flows.length)) {
            throw new Error('Incomplete map project');
        }
    } catch (error) {
        loadProject(previous, { fitView: true });
        throw error;
    }
}

function projectFileName() {
    const d = new Date();
    const pad = n => String(n).padStart(2, '0');
    return `map-project-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.json`;
}

saveProjectBtn.addEventListener('click', () => {
    const jsonString = JSON.stringify(serializeProject(), null, 2);
    const blob = new Blob([jsonString], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = projectFileName();
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
});

openProjectBtn.addEventListener('click', () => {
    fileInput.click();
});

fileInput.addEventListener('change', (event) => {
    const file = event.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (e) => {
        try {
            const data = JSON.parse(e.target.result);
            recordHistory();
            openSavedProject(data);
            recordHistory();
            autosaveNow();
            showToast(`เปิดโปรเจกต์แล้ว: ${file.name}`);
        } catch (error) {
            console.error("Error loading project:", error);
            showToast('เปิดไฟล์นี้ไม่ได้ เพราะไม่ใช่ไฟล์โปรเจกต์ .json ของ Map Tools เลือกไฟล์ที่บันทึกจากปุ่ม "บันทึก" แล้วลองอีกครั้ง');
        }
    };
    reader.onerror = () => showToast('อ่านไฟล์โปรเจกต์ไม่ได้ ลองเลือกไฟล์อีกครั้ง');
    reader.readAsText(file);
    fileInput.value = '';
});

// --- Autosave (browser only) ---
// Keeps the latest work in this browser so a refresh or closed tab does not lose it.
// "Save project" files remain the way to keep or share a project.
let lastAutosave = null;
// Keep the exact value we read or wrote, including metadata and legacy fields.
let storedAutosave = null;
let autosavePaused = false;
let waitingForLock = false;
let preserveUnreadBackup = false;
const saveStatus = getEl('save-status');
const saveWarning = getEl('save-warning');
const backupButton = getEl('backup-btn'), recoveryButton = getEl('restore-original');
const recoveryKey = AUTOSAVE_KEY + ':recovery';
let unreadBackup = null;
function downloadOriginal(raw) {
    downloadBlob(new Blob([raw], { type: 'application/json' }), projectFileName().replace('project', 'recovery'));
}
backupButton.onclick = () => {
    if (unreadBackup != null) downloadOriginal(unreadBackup);
    else saveProjectBtn.click();
};
recoveryButton.onclick = () => {
    try {
        const raw = unreadBackup ?? localStorage.getItem(recoveryKey);
        if (raw != null) return downloadOriginal(raw);
    } catch { /* Storage can become unavailable after startup. */ }
    showToast('ไม่พบไฟล์เดิมในเบราว์เซอร์นี้');
};

function reportSaveFailure(message) {
    if (getEl('save-error').textContent !== message) getEl('save-error').textContent = message;
    saveWarning.hidden = false;
}

function pauseAutosave() {
    autosavePaused = true;
    if (unreadBackup != null) recoveryButton.hidden = false;
    backupButton.textContent = 'ดาวน์โหลดงานในแท็บนี้';
    backupButton.onclick = () => saveProjectBtn.click();
    saveStatus.textContent = 'หยุดบันทึกอัตโนมัติในแท็บนี้';
    reportSaveFailure('มีแท็บอื่นใช้งานอยู่หรือแก้ไขข้อมูลแล้ว จึงหยุดบันทึกอัตโนมัติในแท็บนี้ ดาวน์โหลดงานก่อนปิดแท็บอื่นแล้วโหลดหน้านี้ใหม่');
}

// One writer per origin, even when two tabs try to save for the first time
// together. Release on pagehide so a restored page must claim the lock again.
function claimAutosave() {
    if (autosavePaused || !navigator.locks) return;
    waitingForLock = true;
    navigator.locks.request(AUTOSAVE_KEY, { ifAvailable: true }, lock => {
        waitingForLock = false;
        if (!lock) return pauseAutosave();
        return new Promise(release => window.addEventListener('pagehide', release, { once: true }));
    }).catch(() => {
        // Without Web Locks we still check storage immediately before writing.
        waitingForLock = false;
    });
}
window.addEventListener('pageshow', event => { if (event.persisted) claimAutosave(); });
window.addEventListener('storage', event => {
    if ((event.key === AUTOSAVE_KEY || event.key === null) && event.storageArea === localStorage &&
        event.newValue !== storedAutosave) pauseAutosave();
});

function autosavePayload(data) {
    // Panning and the current time alone are not project changes.
    return JSON.stringify({ ...data, savedAt: undefined, view: undefined });
}

// A 5 MiB image becomes nearly 7 MiB in base64. Store large images separately
// and publish a new reference only after the image transaction has committed.
// Project files, the map and history always keep the original embedded image.
let savedImage = null, writingImage = false, readingImage = false;
function planStore(mode, action) {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(AUTOSAVE_KEY, 1);
        request.onupgradeneeded = () => request.result.createObjectStore('plans', { autoIncrement: true });
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
            const db = request.result;
            try {
                const tx = db.transaction('plans', mode);
                const operation = action(tx.objectStore('plans'));
                tx.oncomplete = () => resolve(operation.result);
                tx.onabort = () => reject(tx.error);
            } catch (error) {
                reject(error);
            } finally {
                db.close();
            }
        };
    });
}

function discardImage(key) {
    // A cleanup failure must never invalidate a successful save.
    planStore('readwrite', store => store.delete(key)).catch(() => {});
}

async function writePlanImage(src) {
    if (writingImage) return;
    writingImage = true;
    const previousStatus = saveStatus.textContent;
    const pending = 'กำลังบันทึกภาพผัง…';
    saveStatus.textContent = pending;
    try {
        const key = await planStore('readwrite', store => store.add(src));
        // Re-read the live project and recheck the tab conflict guard. An
        // undo, replacement or a newer write may have happened in the meantime.
        if (planOverlay.data?.src === src) autosaveNow({ src, key });
        if (savedImage?.key !== key) discardImage(key);
    } catch {
        if (!autosavePaused && planOverlay.data?.src === src) autosaveFailed();
    } finally {
        writingImage = false;
        if (saveStatus.textContent === pending) saveStatus.textContent = previousStatus;
        if (planOverlay.data?.src !== src) autosaveNow();
    }
}

function referenceImage(data, image) {
    data.survey.plan = { ...data.survey.plan, src: undefined, imageKey: image.key };
}

function autosaveNow(prepared = null) {
    if (study.busy || autosavePaused || waitingForLock || readingImage) return;
    try {
        const data = serializeProject();
        const emptyMap = data.markers.length === 0 && data.shapes.length === 0 && !flows.length && !tmc.count && !data.survey.tmcColors && !study.hasData();
        if (emptyMap && preserveUnreadBackup) return;
        const isEmpty = emptyMap && !data.survey.layout.baseFade && !data.survey.layout.vectorStyle && !data.survey.legendLayout;
        const src = data.survey.plan?.src;
        const image = src && savedImage?.src === src ? savedImage : prepared;
        if (image) referenceImage(data, image);
        else if (src?.length >= 5 * 1024 * 1024) return writePlanImage(src);
        const payload = isEmpty ? '' : autosavePayload(data);
        if (payload === lastAutosave && saveWarning.hidden) return;
        // Storage notifications can arrive after a timer or beforeunload.
        // Never overwrite or remove a newer value, even on a retry.
        if (localStorage.getItem(AUTOSAVE_KEY) !== storedAutosave) return pauseAutosave();
        // Preserve the failed restore verbatim before the first new edit can
        // replace it. Quota errors leave the original autosave untouched.
        if (preserveUnreadBackup && storedAutosave != null) {
            localStorage.setItem(recoveryKey, storedAutosave);
            recoveryButton.hidden = false;
        }
        const next = isEmpty ? null : JSON.stringify(data);
        if (isEmpty) localStorage.removeItem(AUTOSAVE_KEY);
        else {
            try {
                localStorage.setItem(AUTOSAVE_KEY, next);
            } catch (error) {
                if (!image && src && error.name === 'QuotaExceededError') return writePlanImage(src);
                throw error;
            }
        }
        if (savedImage && savedImage !== image) discardImage(savedImage.key);
        savedImage = image;
        storedAutosave = next;
        lastAutosave = payload;
        unreadBackup = null;
        backupButton.textContent = 'ดาวน์โหลดไฟล์สำรอง';
        preserveUnreadBackup = false;
        saveWarning.hidden = true;
        saveStatus.textContent = isEmpty ? '' :
            `บันทึกในเบราว์เซอร์ล่าสุด ${new Date(data.savedAt).toLocaleTimeString('th-TH')}`;
    } catch {
        autosaveFailed();
    }
}

function autosaveFailed() {
    // With a new unsaved project, the warning must back up the current
    // work. The original stays available separately in the file menu.
    if (unreadBackup != null) {
        recoveryButton.hidden = false;
        backupButton.textContent = 'ดาวน์โหลดงานปัจจุบัน';
        backupButton.onclick = () => saveProjectBtn.click();
    }
    saveStatus.textContent = '';
    reportSaveFailure('บันทึกอัตโนมัติไม่สำเร็จ กำลังลองอีกครั้ง');
}

async function restoreAutosave() {
    let raw = null;
    // Do not erase an unreadable backup just because the initial map is empty.
    preserveUnreadBackup = true;
    try {
        raw = localStorage.getItem(AUTOSAVE_KEY);
        storedAutosave = raw;
        recoveryButton.hidden = localStorage.getItem(recoveryKey) == null;
    } catch (err) {
        reportSaveFailure('อ่านงานที่บันทึกในเบราว์เซอร์ไม่ได้');
        return;
    }
    if (!raw) {
        preserveUnreadBackup = false;
        lastAutosave = '';
        return;
    }
    try {
        const data = JSON.parse(raw);
        const plan = data.survey?.plan;
        const key = plan?.imageKey;
        const fromStore = plan?.src == null && Number.isSafeInteger(key) && key > 0;
        if (fromStore) {
            readingImage = document.body.inert = true;
            try {
                plan.src = await planStore('readonly', store => store.get(key));
            } finally {
                readingImage = document.body.inert = false;
            }
        }
        openSavedProject(data);
        preserveUnreadBackup = false;
        const restored = serializeProject();
        if (fromStore) {
            savedImage = { key, src: plan.src };
            referenceImage(restored, savedImage);
        }
        lastAutosave = autosavePayload(restored);
        const when = data.savedAt ? new Date(data.savedAt).toLocaleString('th-TH') : '';
        saveStatus.textContent = when ? `บันทึกในเบราว์เซอร์ล่าสุด ${when}` : '';
        showToast(`กู้คืนงานล่าสุดในเบราว์เซอร์แล้ว${when ? ' (' + when + ')' : ''}`);
    } catch (err) {
        unreadBackup = raw;
        backupButton.textContent = 'ดาวน์โหลดต้นฉบับ';
        reportSaveFailure('กู้คืนไฟล์ที่บันทึกไว้ไม่ได้');
        console.warn('Autosave could not be restored', err);
    }
}

// --- Image export ---
// Screen export keeps the original behaviour; paper sizes frame part of the map at a
// chosen DPI and add title, north arrow and scale bar for reports.
const PAPER_MM = { a4l: [297, 210], a4p: [210, 297], a3l: [420, 297], a3p: [297, 420] };
const exportPanel = getEl('export-panel'), exportFrame = getEl('export-frame');
const exportPaper = getEl('export-paper'), exportDpi = getEl('export-dpi'), exportTitle = getEl('export-title');
const exportNorth = getEl('export-north'), exportScale = getEl('export-scale'), exportLegend = getEl('export-legend'), exportLabels = getEl('export-labels');
const exportSizeInfo = getEl('export-size-info');
const IMAGE_PX = { wide: [1920, 1080], classic: [1600, 1200], square: [1080, 1080], portrait: [1200, 1600], tall: [1080, 1920] };
const exportPixels = getEl('export-pixels'), exportSettings = getEl('export-settings');
const exportWidth = getEl('export-width'), exportHeight = getEl('export-height');
const exportScreen = getEl('export-screen'), exportCollapse = getEl('export-collapse');
const exportError = getEl('export-error');
let lastFrame = exportPaper.value;
const reportTemplate = getEl('report-template');
const reportProject = getEl('report-project');
const reportFigure = getEl('report-figure');
const reportPreview = getEl('report-preview');
const reportMessage = getEl('report-message');
const reportKey = 'map-tools-classic:report-template';

function setReportLogo(data) {
    if (data) reportPreview.src = data;
    else reportPreview.removeAttribute('src');
    reportPreview.hidden = getEl('report-remove').hidden = !data;
    previewExport();
}

const reportSelect = getEl('report-templates');
const reportName = getEl('report-name');
const reportFrame = getEl('report-frame');
const reportFields = ['project', 'figure', 'company', 'author', 'reviewer', 'drawing'];
let templates = [];

function loadTemplate(name) {
    const item = templates.find(row => row.name === name) || {};
    reportSelect.replaceChildren(new Option('แม่แบบใหม่', ''), ...templates.map(row => new Option(row.name, row.name)));
    reportSelect.value = reportName.value = item.name || '';
    getEl('report-delete').disabled = !item.name;
    for (const key of reportFields) {
        const input = getEl('report-' + key);
        input.value = String(item[key] || '').slice(0, input.maxLength);
    }
    reportFrame.checked = item.frame !== false;
    reportMessage.textContent = '';
    setReportLogo(/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(item.logo) ? item.logo : '');
}

function storeTemplates(rows, active) {
    try {
        localStorage.setItem(reportKey, JSON.stringify({ active, templates: rows }));
        templates = rows;
        loadTemplate(active);
        return true;
    } catch {
        reportMessage.textContent = 'บันทึกแม่แบบไม่ได้ ยังใช้ส่งออกครั้งนี้ได้';
        return false;
    }
}

try {
    const saved = JSON.parse(localStorage.getItem(reportKey));
    if (saved) {
        // Migrate the single template kept by older versions on the next save.
        templates = Array.isArray(saved.templates) ? saved.templates.filter(row => typeof row?.name === 'string' && row.name)
            : [{ ...saved, name: 'แม่แบบเดิม' }];
        loadTemplate(saved.active ?? templates[0]?.name);
    }
} catch {
    reportMessage.textContent = 'อ่านแม่แบบในเครื่องไม่ได้';
}
reportSelect.onchange = () => loadTemplate(reportSelect.value);

getEl('report-logo').addEventListener('change', async event => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
        reportMessage.textContent = 'ใช้ภาพ PNG, JPG หรือ WebP ขนาดไม่เกิน 5 MB';
        return;
    }
    const controls = reportTemplate.querySelectorAll('button:not(:disabled), input[type=file], select');
    controls.forEach(el => { el.disabled = true; });
    getEl('export-pdf').disabled = getEl('export-run-btn').disabled = true;
    try {
        const image = await createImageBitmap(file);
        const scale = Math.min(1, 512 / image.width, 256 / image.height);
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));
        canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
        image.close();
        setReportLogo(canvas.toDataURL());
        reportMessage.textContent = '';
    } catch {
        reportMessage.textContent = 'อ่านไฟล์โลโก้ไม่ได้ ลองเลือกภาพอื่น';
    } finally {
        controls.forEach(el => { el.disabled = false; });
        layoutExportFrame();
    }
});

getEl('report-remove').addEventListener('click', () => setReportLogo(''));
getEl('report-save').addEventListener('click', async () => {
    const name = (reportName.value.trim() || reportProject.value.trim() || 'มาตรฐาน').slice(0, reportName.maxLength);
    const entry = { name, frame: reportFrame.checked, logo: reportPreview.getAttribute('src') };
    for (const key of reportFields) entry[key] = getEl('report-' + key).value.trim();
    const rows = templates.slice(), index = rows.findIndex(row => row.name === name);
    if (index >= 0 && name !== reportSelect.value && !await confirmAction('บันทึกทับแม่แบบ', 'แทนที่แม่แบบ “' + name + '” ที่บันทึกไว้หรือไม่', 'บันทึกทับ')) return;
    rows[index < 0 ? rows.length : index] = entry;
    if (storeTemplates(rows, name)) {
        reportTemplate.open = false;
        showToast('บันทึกแม่แบบในเบราว์เซอร์แล้ว');
    }
});
getEl('report-clear').onclick = () => {
    loadTemplate('');
    if (storeTemplates(templates, '')) reportMessage.textContent = 'ล้างช่องกรอกแล้ว แม่แบบที่บันทึกยังอยู่';
};
getEl('report-delete').onclick = async () => {
    const name = reportSelect.value;
    if (name && await confirmAction('ลบแม่แบบ', 'ลบแม่แบบ “' + name + '” จากเบราว์เซอร์นี้หรือไม่', 'ลบแม่แบบ') &&
        storeTemplates(templates.filter(row => row.name !== name), '')) reportMessage.textContent = 'ลบแม่แบบแล้ว';
};
new ResizeObserver(() => {
    if (!exportPanel.classList.contains('hidden') && !document.body.classList.contains('exporting')) layoutExportFrame();
}).observe(exportPanel);

const scaleControl = L.control.scale({ metric: true, imperial: false, position: 'bottomright', maxWidth: 160 }).addTo(map);

// Bound the output canvas allocation, including dimensions from a saved view.
function validPixels(w, h) {
    return [w, h].every(n => Number.isInteger(n) && n >= 1 && n <= 8192) && w * h <= 20000000;
}

function exportTargetPx() {
    if (exportPaper.value === 'screen') return null;
    const paper = PAPER_MM[exportPaper.value];
    if (!paper) return { w: exportWidth.valueAsNumber, h: exportHeight.valueAsNumber };
    const dpi = parseInt(exportDpi.value, 10) || 200;
    return { w: Math.round(paper[0] / 25.4 * dpi), h: Math.round(paper[1] / 25.4 * dpi), dpi };
}

function compactExport(compact) {
    exportSettings.hidden = compact;
    exportCollapse.textContent = compact ? 'ตั้งค่า' : 'ย่อแผง';
    exportCollapse.setAttribute('aria-expanded', String(!compact));
}

function layoutExportFrame() {
    scheduleReportCheck();
    const key = exportPaper.value, screen = key === 'screen';
    const paper = Object.hasOwn(PAPER_MM, key);
    if (Object.hasOwn(IMAGE_PX, key)) [exportWidth.value, exportHeight.value] = IMAGE_PX[key];
    const t = exportTargetPx();
    const invalid = t && !validPixels(t.w, t.h);
    if (invalid && exportSettings.hidden) compactExport(false);
    reportTemplate.hidden = exportTitle.parentElement.hidden = exportNorth.parentElement.hidden = screen;
    exportDpi.disabled = exportDpi.parentElement.hidden = !paper;
    exportPixels.hidden = screen || paper;
    exportScreen.setAttribute('aria-pressed', String(screen));
    getEl('export-screen-hint').hidden = !screen;
    exportError.textContent = invalid ? 'กรอกกว้างและสูงเป็นจำนวนเต็ม 1–8,192 px ภาพรวมไม่เกิน 20 ล้านพิกเซล' : '';
    getEl('export-pdf').disabled = getEl('export-run-btn').disabled = !!invalid || getEl('report-logo').disabled;
    getEl('save-frame').disabled = getEl('arrange-frame').disabled = exportCollapse.disabled = !!invalid;
    if (invalid || screen) {
        document.body.classList.remove('export-small');
        exportFrame.classList.add('hidden');
        exportFrame.replaceChildren();
        const r = map.getContainer().getBoundingClientRect();
        exportSizeInfo.textContent = invalid ? 'ตรวจขนาดภาพ' : `${Math.round(r.width)} × ${Math.round(r.height)} px`;
        refreshLegendArea();
        return;
    }
    lastFrame = key;
    const panelBottom = exportPanel.getBoundingClientRect().bottom;
    const margin = window.innerWidth <= 700 ? 8 : 16;
    const availW = window.innerWidth - margin * 2;
    const availH = window.innerHeight - panelBottom - margin * 2;
    // Match the rounded pixel target. Rounding both frame dimensions independently
    // can magnify a half-pixel difference into several pixels at print resolution.
    const ratio = t.w / t.h;
    const maxWidth = Math.max(1, Math.floor(Math.min(availW, availH * ratio)));
    let w = maxWidth;
    let h = Math.max(1, Math.round(w / ratio));
    for (let candidate = w - 1; candidate > maxWidth * 0.95; candidate--) {
        const height = Math.max(1, Math.round(candidate / ratio));
        if (Math.abs(height / candidate - 1 / ratio) < Math.abs(h / w - 1 / ratio)) {
            w = candidate;
            h = height;
        }
    }
    const proportion = Math.max(.48, Math.min(1, w / 560, h / 360));
    document.body.classList.toggle('export-small', proportion < 1);
    document.body.style.setProperty('--report-scale', proportion);
    exportFrame.style.width = `${w}px`;
    exportFrame.style.height = `${h}px`;
    exportFrame.style.left = `${Math.round((window.innerWidth - w) / 2)}px`;
    exportFrame.style.top = `${Math.round(panelBottom + margin + (availH - h) / 2)}px`;
    exportFrame.classList.remove('hidden');
    exportSizeInfo.textContent = `${t.w} × ${t.h} px`;
    refreshLegendArea();
}

// The renderer edits a private set of bubble, symbol and tooltip offsets.
// History, project files and autosave continue to read the main layout.
let exportLayout = null;
const vectorFlags = { hidePoi: 'vector-hide-poi', hideBuildings: 'vector-hide-buildings', mainRoads: 'vector-main-roads' };
const vectorColors = ['road', 'land', 'water'];
function readVectorStyle(value) {
    if (!value || typeof value !== 'object') return;
    const style = {};
    for (const key of Object.keys(vectorFlags)) if (value[key] === true) style[key] = true;
    for (const key of vectorColors) {
        if (typeof value[key] === 'string' && /^#[0-9a-f]{6}$/i.test(value[key])) style[key] = value[key];
    }
    if (Object.keys(style).length) return style;
}
// An untouched map keeps its layout until the first full arrangement.
// Explicitly switching zoom layout off overrides that initial opt-in.
function layoutOptions(value) {
    const baseFade = Number.isFinite(value?.baseFade) ? Math.min(90, Math.round(value.baseFade)) : 0;
    const vectorStyle = readVectorStyle(value?.vectorStyle);
    return { autoZoom: typeof value?.autoZoom === 'boolean' ? value.autoZoom : null, lockManual: value?.lockManual !== false,
        ...(baseFade > 0 && { baseFade }), ...(vectorStyle && { vectorStyle }) };
}
let mapLayout = layoutOptions();
const activeLayout = () => exportLayout?.options ?? mapLayout;
// Tint the composite once, below the plan and drawings. html2canvas otherwise
// multiplies pane opacity into every overlapping tile of the Hybrid basemap.
const baseFadePane = map.createPane('baseFadePane');
baseFadePane.id = 'base-fade-pane';
baseFadePane.hidden = true;
function positionBaseFade() {
    if (!baseFadePane.hidden) L.DomUtil.setPosition(baseFadePane, map.containerPointToLayerPoint([0, 0]));
}
map.on('move', positionBaseFade);
function syncBaseFade() {
    const fade = activeLayout().baseFade || 0;
    baseFadePane.hidden = !fade;
    baseFadePane.style.opacity = fade / 100;
    positionBaseFade();
    for (const scope of ['map', 'frame']) {
        const level = (scope === 'map' ? mapLayout : activeLayout()).baseFade || 0;
        const slider = getEl(scope + '-base-fade');
        getEl(scope + '-fade').checked = level > 0;
        slider.value = level;
        slider.setAttribute('aria-valuetext', level + '%');
        slider.nextElementSibling.value = level + '%';
    }
}
function setBaseFade(level) {
    if (level) activeLayout().baseFade = level;
    else delete activeLayout().baseFade;
    syncBaseFade();
}
function syncLayoutOptions() {
    syncBaseFade();
    syncVectorStyle();
    for (const scope of ['map', 'frame']) {
        const options = scope === 'map' ? mapLayout : activeLayout();
        getEl(scope + '-auto-zoom').checked = !!options.autoZoom;
        getEl(scope + '-lock-manual').checked = options.lockManual;
    }
}
for (const scope of ['map', 'frame']) {
    getEl(scope + '-fade').onchange = e => setBaseFade(e.target.checked ? 45 : 0);
    getEl(scope + '-base-fade').oninput = e => setBaseFade(e.target.valueAsNumber);
    getEl(scope + '-auto-zoom').onchange = e => { activeLayout().autoZoom = e.target.checked; };
    getEl(scope + '-lock-manual').onchange = e => { activeLayout().lockManual = e.target.checked; };
}
function labelLockedFor(marker) {
    return exportLayout ? exportLayout.lockedLabels.has(marker) : marker.labelLocked;
}
function setLabelLock(marker, locked) {
    if (!exportLayout) marker.labelLocked = locked;
    else if (locked) exportLayout.lockedLabels.add(marker);
    else exportLayout.lockedLabels.delete(marker);
}
function pixelOffset(pair) {
    if (Array.isArray(pair) && pair.length === 2 && pair.every(n => Number.isFinite(n) && Math.abs(n) <= 20000)) {
        return pair.slice();
    }
}
function pinOffsetFor(marker) {
    return exportLayout ? exportLayout.pins.get(marker) : marker.pinOffset;
}
// Offset the artwork, never Leaflet's LatLng. The dot at the geographic
// anchor remains the origin for distances, rings, routing and file exchange.
function pinLink(x, y) {
    if (!x && !y) return '';
    return `<g stroke-linecap="round" fill="#12334a">
        <path d="M0 0L${x} ${y}" stroke="white" stroke-width="4"/>
        <path d="M0 0L${x} ${y}" stroke="#12334a" stroke-width="1.5"/>
        <circle r="3" stroke="white" stroke-width="1.5"/></g>`;
}
function renderPin(marker) {
    const el = marker.getElement();
    if (!el) return;
    scheduleLabelLinks();
    const offset = pinOffsetFor(marker), [x, y] = offset || [0, 0];
    const [ax, ay] = marker.options.icon.options.iconAnchor;
    el.style.marginLeft = (x - ax) + 'px';
    el.style.marginTop = (y - ay) + 'px';
    el.querySelector('.survey-marker-icon')?.classList.toggle('arranged', !!offset);
    stylePinLabel(marker, marker.getTooltip());
    el.querySelector('.pin-link')?.remove();
    if (x || y) {
        const left = Math.min(0, x) - 5, top = Math.min(0, y) - 5;
        const w = Math.abs(x) + 10, h = Math.abs(y) + 10;
        el.insertAdjacentHTML('afterbegin', `<div class="pin-link" style="left:${ax - x + left}px;top:${ay - y + top}px">
            <svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${left} ${top} ${w} ${h}">${pinLink(x, y)}</svg></div>`);
    }
    const popup = marker.getPopup();
    if (popup) popup.options.offset = [x, y + 7 + (offset && marker.pointType === 'tmc_signal' ? 41 : 0)];
}
function positionPin(marker, offset) {
    if (exportLayout) exportLayout.pins.set(marker, offset);
    else marker.pinOffset = offset;
    renderPin(marker);
}
function stylePinLabel(marker, tooltip) {
    const label = tooltip?.getElement(), arranged = !!pinOffsetFor(marker);
    label?.classList.toggle('arranged', arranged);
}
function labelOffsetFor(marker) {
    return exportLayout ? exportLayout.offsets.get(marker) : marker.labelOffset;
}

// A separate line runs from the displayed icon to a distant label. Both
// ends are measured after Leaflet has updated the tooltip and its margins.
let labelLinkFrame;
function labelLeader(icon, left, top, width, height) {
    const x = icon.left + icon.width / 2, y = icon.top + icon.height / 2;
    const dx = Math.max(left, Math.min(x, left + width)) - x;
    const dy = Math.max(top, Math.min(y, top + height)) - y;
    const t = Math.min(icon.width / (2 * Math.abs(dx)), icon.height / (2 * Math.abs(dy)));
    if (t < 1 && (1 - t) * Math.hypot(dx, dy) > 14) {
        return { x1: x + t * dx, y1: y + t * dy, x2: x + dx, y2: y + dy };
    }
}
function scheduleLabelLinks() {
    scheduleReportCheck();
    labelLinkFrame ??= requestAnimationFrame(refreshLabelLinks);
}
function refreshLabelLinks() {
    cancelAnimationFrame(labelLinkFrame);
    labelLinkFrame = null;
    const changes = [];
    for (const m of markers) {
        const el = m.getElement();
        if (!el) continue;
        const old = el.querySelector('.label-link');
        if (!old && !labelOffsetFor(m) && !pinOffsetFor(m)) continue;
        const label = m.getTooltip()?.getElement()?.getBoundingClientRect();
        let markup = '';
        if (label?.width) {
            const base = el.getBoundingClientRect();
            const tall = el.querySelector('.ph-map-pin')?.getBoundingClientRect();
            const icon = tall?.width ? tall : base;
            const line = labelLeader(icon, label.left, label.top, label.width, label.height);
            if (line) {
                const { x1, y1, x2, y2 } = line;
                const left = Math.min(x1, x2) - 3, top = Math.min(y1, y2) - 3;
                const w = Math.abs(x2 - x1) + 6, h = Math.abs(y2 - y1) + 6;
                const path = `M${x1 - left} ${y1 - top}L${x2 - left} ${y2 - top}`;
                markup = `<div class="label-link" aria-hidden="true" style="left:${left - base.left}px;top:${top - base.top}px">
                    <svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" stroke-linecap="round">
                    <path d="${path}" stroke="white" stroke-width="3.5"/>
                    <path d="${path}" stroke="#244961" stroke-width="1.4"/></svg></div>`;
            }
        }
        if (old || markup) changes.push({ el, old, markup });
    }
    for (const { el, old, markup } of changes) {
        old?.remove();
        if (markup) el.insertAdjacentHTML('beforeend', markup);
    }
}
map.on('moveend', scheduleLabelLinks);
document.fonts.addEventListener('loadingdone', scheduleLabelLinks);
exportLabels.addEventListener('change', scheduleLabelLinks);

function positionLabel(marker, offset) {
    if (exportLayout) exportLayout.offsets.set(marker, offset);
    else if (offset) marker.labelOffset = offset;
    else delete marker.labelOffset;
    const tooltip = marker.getTooltip();
    if (tooltip) {
        tooltip.options.offset = offset || [0, 0];
        tooltip.update();
        scheduleLabelLinks();
    }
}
function beginExportLayout() {
    if (exportLayout || study.busy) return;
    const rows = tmc.serialize();
    exportLayout = { rows, offsets: new Map(markers.map(m => [m, m.labelOffset])), pins: new Map(markers.map(m => [m, m.pinOffset])),
        legendLayout,
        options: { ...mapLayout }, lockedLabels: new Set(markers.filter(m => m.labelLocked)),
        hidden: [...hiddenLayers], legend: legendVisible, labels: areLabelsVisible };
    syncLayoutOptions();
    tmc.restore(rows, tmc.links);
    markers.forEach(m => m.dragging?.disable());
}
getEl('apply-layout').onclick = () => {
    if (!exportLayout || study.busy) return;
    // Later adjustments still belong only to this preview.
    exportLayout.rows = tmc.serialize().map(d => ({ ...d, offset: d.offset.slice() }));
    legendLayout = exportLayout.legendLayout;
    mapLayout = { ...exportLayout.options };
    syncLayoutOptions();
    for (const [marker, offset] of exportLayout.offsets) {
        marker.labelLocked = labelLockedFor(marker);
        marker.pinOffset = exportLayout.pins.get(marker)?.slice();
        if (offset) marker.labelOffset = offset.slice();
        else delete marker.labelOffset;
    }
    recordHistory();
    autosaveNow();
    showToast('ใช้การจัดวางและพื้นหลังกับแผนที่หลักแล้ว');
};

function openExportPanel({ restore = false } = {}) {
    if (!restore) compactExport(matchMedia('(max-width: 700px), (max-height: 520px)').matches);
    activePin?.closePopup();
    closeFloatingPanels();
    stopAllDrawing();
    hideContextMenu();
    toolPanel.classList.add('hidden');
    exportLegend.checked = legendVisible;
    exportLabels.checked = areLabelsVisible;
    beginExportLayout();
    getEl('frame-align').hidden = !tmc.count || hiddenLayers.has('tmc');
    getEl('export-layout').hidden = !tmc.count && !markers.length && !drawnItems.getLayers().some(routingCaption);
    exportPanel.classList.remove('hidden');
    document.body.classList.add('export-framing');
    scheduleLabelLinks();
    layoutExportFrame();
}

function closeExportPanel() {
    clearReportFocus();
    legendSizer.hidePopover?.();
    tmc.endSizing();
    exportFrame.replaceChildren();
    exportPanel.classList.add('hidden');
    exportFrame.classList.add('hidden');
    document.body.classList.remove('export-framing', 'export-small');
    document.body.style.removeProperty('--report-scale');
    compactExport(false);
    if (exportLayout) {
        const main = exportLayout;
        exportLayout = null;
        syncLayoutOptions();
        tmc.restore(main.rows, tmc.links);
        restoreLayers(main);
        legendVisible = main.legend;
        areLabelsVisible = main.labels;
        toggleLegendBtn.setAttribute('aria-pressed', String(legendVisible));
        applyLabelVisibility();
        for (const m of markers) {
            renderPin(m);
            positionLabel(m, m.labelOffset);
        }
        updateLegend();
    }
}

exportImageBtn.addEventListener('click', () => openExportPanel());
getEl('export-cancel-btn').addEventListener('click', closeExportPanel);
exportScreen.addEventListener('click', () => {
    exportPaper.value = exportPaper.value === 'screen' ? lastFrame : 'screen';
    layoutExportFrame();
});
exportCollapse.addEventListener('click', () => {
    compactExport(!exportSettings.hidden);
    layoutExportFrame();
});
exportPixels.addEventListener('input', () => {
    exportPaper.value = 'custom';
    layoutExportFrame();
});
exportPaper.addEventListener('change', layoutExportFrame);
exportDpi.addEventListener('change', layoutExportFrame);
window.addEventListener('resize', () => { if (!exportPanel.classList.contains('hidden')) layoutExportFrame(); });

function tileLayersOf(layer) {
    if (!layer) return [];
    if (layer instanceof L.GridLayer) return [layer];
    if (layer.getLayers) return layer.getLayers().flatMap(tileLayersOf);
    return [];
}

function failedBasemap() {
    if (currentLayer.isVectorBasemap) return vectorLoadFailed;
    const bounds = map.getContainer().getBoundingClientRect();
    return tileLayersOf(currentLayer).some(layer => {
        const container = layer.getContainer();
        if (!container) return false;
        return [...container.querySelectorAll('img.leaflet-tile')].some(tile => {
            if (!tile.complete || !tile.getAttribute('src')) return false;
            // A provider may return a readable error image with HTTP 403.
            if (tile.naturalWidth && !(performance.getEntriesByName(tile.src).at(-1)?.responseStatus >= 400)) return false;
            const rect = tile.getBoundingClientRect();
            return rect.bottom > bounds.top && rect.right > bounds.left && rect.top < bounds.bottom && rect.left < bounds.right;
        });
    });
}

const basemapWarning = getEl('basemap-warning');
const libertyName = 'Vector · Liberty (คมชัด)';
let vectorLoadFailed = false;
let dismissedMapWarning = false;
let mapWarningFrame;
function refreshBasemapWarning() {
    cancelAnimationFrame(mapWarningFrame);
    mapWarningFrame = requestAnimationFrame(() => {
        const failed = failedBasemap();
        if (!failed) dismissedMapWarning = false;
        basemapWarning.hidden = !failed || dismissedMapWarning;
        if (basemapWarning.hidden) return;
        getEl('basemap-message').textContent = `${currentBaseMapName} โหลดไม่ครบ`;
        getEl('basemap-alternative').textContent = currentBaseMapName === libertyName ? 'ใช้ OSM ปกติ' : 'ใช้ Liberty';
    });
}
Object.values(baseMaps).flatMap(tileLayersOf).forEach(layer => {
    layer.on('tileerror load tileunload', refreshBasemapWarning);
});
map.on('moveend', refreshBasemapWarning);
getEl('basemap-dismiss').addEventListener('click', () => {
    dismissedMapWarning = true;
    basemapWarning.hidden = true;
});
getEl('basemap-alternative').addEventListener('click', () => {
    switchBaseMap(currentBaseMapName === libertyName ? 'แผนที่ปกติ' : libertyName);
});

function confirmPartialExport(title = 'แผนที่พื้นหลังโหลดไม่ครบ',
    message = `ภาพจาก ${currentBaseMapName} อาจมีพื้นที่ว่าง ลองเปลี่ยนแผนที่พื้นหลังหรือรอให้โหลดเสร็จ`) {
    const warning = getEl('export-warning');
    getEl('export-warning-title').textContent = title;
    getEl('export-warning-message').textContent = message;
    warning.returnValue = '';
    warning.showModal();
    return new Promise(resolve => {
        warning.addEventListener('close', () => resolve(warning.returnValue), { once: true });
    });
}

function waitForTiles(timeoutMs = 12000) {
    const layers = tileLayersOf(currentLayer);
    const start = Date.now();
    return new Promise(resolve => {
        (function check() {
            const gl = currentLayer && currentLayer.isVectorBasemap && currentLayer.getMaplibreMap ? currentLayer.getMaplibreMap() : null;
            const glBusy = gl ? !(gl.loaded() && gl.areTilesLoaded()) : false;
            const busy = glBusy || layers.some(l => l.isLoading && l.isLoading());
            if (!busy || Date.now() - start > timeoutMs) setTimeout(() => resolve(!busy), 300);
            else setTimeout(check, 150);
        })();
    });
}

function makeExportControls(opts) {
    const added = [];
    function add(control) {
        if (opts.preview) exportFrame.append(control.onAdd());
        else added.push(control.addTo(map));
    }
    const project = reportProject.value.trim();
    const figure = reportFigure.value.trim();
    const title = [figure && `รูปที่ ${figure}`, opts.title].filter(Boolean).join('  ');
    if (!opts.mapOnly && (title || project || !reportPreview.hidden)) {
        const c = L.control({ position: 'topleft' });
        c.onAdd = () => {
            const d = L.DomUtil.create('div', 'export-title-block');
            const date = new Date().toLocaleDateString('th-TH', { year: 'numeric', month: 'long', day: 'numeric' });
            d.style.maxWidth = Math.round(opts.width * 0.72) + 'px';
            if (!reportPreview.hidden) {
                const logo = L.DomUtil.create('img', '', d);
                logo.src = reportPreview.src;
                logo.alt = '';
            }
            const text = L.DomUtil.create('div', '', d);
            if (project) L.DomUtil.create('div', 'export-project', text).textContent = project;
            if (title) L.DomUtil.create('div', 'export-title-text', text).textContent = title;
            L.DomUtil.create('div', 'export-title-date', text).textContent = date;
            return d;
        };
        add(c);
    }
    if (opts.north) {
        const c = L.control({ position: 'topright' });
        c.onAdd = () => {
            const d = L.DomUtil.create('div', 'export-north');
            d.innerHTML = `<svg width="44" height="56" viewBox="0 0 44 56" xmlns="http://www.w3.org/2000/svg"><text x="22" y="13" text-anchor="middle" font-size="13" font-weight="600" font-family="Sarabun, sans-serif" fill="#111827">N</text><path d="M22 17 L32 50 L22 43 L12 50 Z" fill="#fff" stroke="#111827" stroke-width="1.5" stroke-linejoin="round"/><path d="M22 17 L22 43 L12 50 Z" fill="#111827"/></svg>`;
            return d;
        };
        add(c);
    }
    return added;
}

// Render the same title and north arrow used for the PNG. Use copies of the
// live legend and scale so previewing never changes map settings or history.
function previewExport() {
    scheduleReportCheck();
    if (document.body.classList.contains('exporting') || exportPanel.classList.contains('hidden')) return;
    if (exportFrame.classList.contains('hidden')) {
        positionLegend(legendControl.getContainer());
        return;
    }
    exportFrame.replaceChildren();
    makeExportControls({ title: exportTitle.value.trim(), north: exportNorth.checked, width: exportFrame.offsetWidth, preview: true });
    const legend = legendControl.getContainer();
    if (exportLegend.checked && legend.querySelector('.survey-legend-row, .tmc-legend')) {
        const copy = legend.cloneNode(true);
        copy.classList.remove('hidden');
        exportFrame.append(copy);
    }
    const credit = map.attributionControl.getContainer().cloneNode(true);
    credit.inert = true;
    exportFrame.append(credit);
    if (exportScale.checked) {
        const scale = scaleControl.getContainer().cloneNode(true);
        scale.style.bottom = (credit.getBoundingClientRect().height + 3) + 'px';
        exportFrame.append(scale);
    }
    positionLegend(exportFrame.querySelector('.survey-legend'));
}
// Recount after pans and frame changes without resyncing all survey layers.
function refreshLegendArea() {
    if (document.body.classList.contains('exporting')) return;
    if (activeLegendLayout()?.scope === 'frame') renderLegend();
    else previewExport();
}
map.on('moveend', refreshLegendArea);
exportPanel.addEventListener('input', previewExport);

function exportArea() {
    return (exportPaper.value === 'screen' ? map.getContainer() : exportFrame).getBoundingClientRect();
}
function inArea(area, point) {
    return point.x >= area.left && point.x < area.right && point.y >= area.top && point.y < area.bottom;
}

function reportIntersects(a, b) {
    if (a.radius && b.radius) return Math.hypot(a.x - b.x, a.y - b.y) < a.radius + b.radius;
    if (b.radius) return reportIntersects(b, a);
    if (a.radius) return Math.hypot(Math.max(b.left - a.x, a.x - b.right, 0),
        Math.max(b.top - a.y, a.y - b.bottom, 0)) < a.radius;
    return a.right > b.left && a.bottom > b.top && a.left < b.right && a.top < b.bottom;
}

// Measure the rendered elements, not only the geographic anchors. A name
// above a circle and Leaflet's offset label both extend beyond the pin.
function clippedItems(visible = [], review, outside) {
    const disc = rect => ({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, radius: rect.width / 2 });
    const diagramParts = element => [
        disc(element.querySelector('.tmc-art > svg > circle').getBoundingClientRect()),
        element.querySelector('.tmc-art > svg > rect').getBoundingClientRect()
    ];
    const area = exportArea(), issues = [];
    const kindName = { bubble: 'วง TMC', badge: 'เลข TMC', round: 'หมุด', pin: 'หมุด', label: 'ป้าย' };
    function check(point, element, name, kind, owner) {
        if (!inArea(area, map.latLngToContainerPoint(point))) {
            // A diagram can extend onto the page even when its anchor is
            // outside. Keep it out of traffic totals but flag the broken leader.
            if (kind !== 'bubble' || !element || !reportIntersects(element.getBoundingClientRect(), area) ||
                !diagramParts(element).some(part => reportIntersects(part, area))) return;
            const text = name + ' · พิกัดอยู่นอกกรอบ';
            const issue = { text, detail: 'เลื่อนแผนที่ให้เห็นทั้งจุดสำรวจและวง', targets: [{ kind: 'badge', owner }], outside: true };
            issues.push(text);
            review?.push(issue);
            outside?.push(issue);
            return;
        }
        const focus = { kind, owner };
        if (review && kind === 'bubble') checkDiagram(review, owner, name, element);
        function clipped(reason) {
            const text = name + ' · ' + reason;
            issues.push(text);
            review?.push({ text, targets: [focus] });
        }
        const r = element?.getBoundingClientRect();
        if (!r?.width || !r.height || r.right <= area.left || r.left >= area.right ||
            r.bottom <= area.top || r.top >= area.bottom) {
            clipped('ไม่อยู่ในภาพ');
            return;
        }
        if (r.left < area.left || r.top < area.top || r.right > area.right || r.bottom > area.bottom) {
            clipped('ถูกตัด');
        }
        if (review && kind === 'label') checkLabelSize(review, name, parseFloat(getComputedStyle(element).fontSize), focus);
        // The corners of a TMC drawing are transparent. Count its caption
        // and disc as one object, even when both touch the same label.
        const parts = kind === 'bubble' ? diagramParts(element) : [kind === 'badge' || kind === 'round' ? disc(r) : r];
        visible.push({ name, r, parts, kind: kindName[kind], focus });
    }
    if (!hiddenLayers.has('tmc')) tmc.checkBounds(check);
    for (const m of markers) {
        if (!map.hasLayer(m)) continue;
        check(m.getLatLng(), m.getElement(), 'หมุด ' + (displayName(m) || SURVEY_TYPES[m.pointType].label),
            m.pointType.startsWith('tmc_') ? 'round' : 'pin', m);
        if (exportLabels.checked && (m.code || m.labelText)) {
            check(m.getLatLng(), m.getTooltip()?.getElement(), 'ป้าย ' + displayName(m), 'label', m);
        }
    }
    return issues;
}

function exportIssues(review, outside) {
    const items = [], clipped = clippedItems(items, review, outside), pairs = [];
    if (review && exportLegend.checked) {
        const source = exportPaper.value === 'screen' ? map.getContainer() : exportFrame;
        const r = source.querySelector('.survey-legend')?.getBoundingClientRect();
        if (r?.width && r.height) items.push({ name: 'คำอธิบายสัญลักษณ์', kind: 'คำอธิบาย', r, parts: [r], focus: { kind: 'legend' } });
    }
    const categories = new Map();
    let count = 0;
    items.sort((a, b) => a.r.left - b.r.left);
    for (let i = 0; i < items.length; i++) {
        const a = items[i];
        for (let j = i + 1; j < items.length && items[j].r.left < a.r.right; j++) {
            const b = items[j];
            if (a.r.bottom <= b.r.top || a.r.top >= b.r.bottom) continue;
            if (!a.parts.some(x => b.parts.some(y => reportIntersects(x, y)))) continue;
            count++;
            const category = [a.kind, b.kind].sort().join(' กับ ');
            categories.set(category, (categories.get(category) || 0) + 1);
            if (pairs.length < 40) {
                const text = a.name + ' ซ้อนกับ ' + b.name;
                pairs.push(text);
                review?.push({ text, targets: [a.focus, b.focus] });
            }
        }
    }
    if (count > pairs.length) {
        const text = 'และอีก ' + (count - pairs.length) + ' คู่';
        pairs.push(text);
        review?.push({ text, arrange: true });
    }
    const summary = [...categories].sort((a, b) => b[1] - a[1]).map(([kind, n]) => kind + ' ' + n + ' คู่').join(' · ');
    return { clipped, pairs, count, summary };
}

// The accessibility check is advisory. Measure the output rather than
// assuming that a high DPI setting increases the printed text size.
function checkLabelSize(review, name, cssPx, focus) {
    const target = exportTargetPx();
    const pixels = cssPx * (target ? target.w / exportArea().width : 1);
    const size = target?.dpi ? pixels * 72 / target.dpi : pixels;
    if (!(size < (target?.dpi ? 8 : 12))) return;
    const unit = target?.dpi ? ' pt' : ' px';
    review.push({ text: name, detail: 'ตัวอักษรเล็กประมาณ ' + size.toFixed(1) + unit,
        resize: focus.kind === 'bubble', targets: [focus] });
}

function checkDiagram(review, data, name, element) {
    const conflicts = tmc.restrictedVolumes(data, true);
    if (conflicts.length) {
        const first = conflicts[0];
        review.push({ text: name + ' · มีปริมาณในทิศห้าม ' + conflicts.length + ' ช่อง',
            detail: first.detail + ' · ไม่นำมารวมยอด', restricted: true,
            movement: { id: data.id, from: first.from, to: first.to, time: first.key } });
    }
    const missing = tmc.missingBase(data);
    if (missing.length) {
        const first = missing[0];
        const turn = first.from === first.to ? 'กลับรถ' : tmc.armName(data, first.to);
        const direction = tmc.armName(data, first.from) + ' → ' + turn;
        review.push({ text: name + ' · ยังว่าง ' + missing.length + ' ช่อง',
            detail: 'เริ่มที่ ' + direction + ' · ' + (first.time === 'am' ? 'เช้า' : 'เย็น'),
            movement: { id: data.id, ...first } });
    }
    // The SVG viewBox is 452 units wide. Use the smallest visible count.
    let font = Infinity;
    for (const label of element?.querySelectorAll('[data-move] text') || []) {
        font = Math.min(font, Number(label.getAttribute('font-size')));
    }
    checkLabelSize(review, name, font * data.size / 452, { kind: 'bubble', owner: data });
}

const reportCheck = getEl('report-check'), reviewDialog = getEl('report-review');
let reportTimer;
function readReport() {
    const issues = [];
    exportIssues(issues);
    return issues;
}
function refreshReportCount() {
    const invalid = getEl('export-run-btn').disabled;
    const issues = invalid ? [] : readReport();
    const counter = getEl('report-count');
    reportCheck.disabled = invalid;
    counter.hidden = !issues.length;
    counter.textContent = issues.length > 99 ? '99+' : String(issues.length);
    reportCheck.title = issues.length ? 'พบ ' + issues.length + ' รายการที่ควรตรวจ' : 'ตรวจข้อมูลและการจัดหน้า';
    return issues;
}
function scheduleReportCheck() {
    if (!document.body.classList.contains('export-framing') || study.busy) return;
    clearTimeout(reportTimer);
    reportTimer = setTimeout(() => {
        if (exportLayout && !study.busy && !document.body.classList.contains('exporting')) refreshReportCount();
    }, 140);
}
document.addEventListener('pointerup', scheduleReportCheck, true);
getEl('tmc-sizer').addEventListener('input', scheduleReportCheck);

function clearReportFocus() {
    for (const el of document.querySelectorAll('.report-locate')) el.classList.remove('report-locate');
}
function locateReportIssue(issue) {
    if (issue.movement) {
        const { id, from, to, time } = issue.movement;
        tmc.openMovement(id, from, to, time);
        return;
    }
    if (issue.arrange) return arrangeSurvey(true, true);
    clearReportFocus();
    const area = exportArea();
    for (const { kind, owner } of issue.targets) {
        let element;
        if (kind === 'legend') {
            element = (exportPaper.value === 'screen' ? map.getContainer() : exportFrame).querySelector('.survey-legend');
        } else if (kind === 'bubble' || kind === 'badge') {
            tmc.checkBounds((point, el, name, type, data) => {
                if (type === kind && data.id === owner.id) {
                    element = el;
                    if (issue.resize) tmc.openSizing(data);
                }
            });
        } else element = kind === 'label' ? owner.getTooltip()?.getElement() : owner.getElement();
        if (!element) continue;
        const bounds = element.getBoundingClientRect();
        if (issue.outside) {
            // Pan just far enough to see the point. Keep the current zoom and offsets.
            const p = map.latLngToContainerPoint(owner.point);
            const delta = (v, lo, hi) => {
                const pad = Math.min(36, (hi - lo) / 2);
                return v - Math.min(hi - pad, Math.max(lo + pad, v));
            };
            map.panBy([delta(p.x, area.left, area.right), delta(p.y, area.top, area.bottom)], { animate: false });
        } else if (bounds.right <= area.left || bounds.left >= area.right || bounds.bottom <= area.top || bounds.top >= area.bottom) {
            map.panBy([bounds.x + bounds.width / 2 - area.x - area.width / 2,
                bounds.y + bounds.height / 2 - area.y - area.height / 2], { animate: false });
        }
        element.classList.add('report-locate');
        setTimeout(() => element.classList.remove('report-locate'), 5000);
    }
}

function showReportReview(reports, openJob) {
    const results = getEl('review-results');
    results.replaceChildren();
    const flagged = reports.filter(report => report.issues.length);
    const count = flagged.reduce((n, report) => n + report.issues.length, 0);
    const scope = openJob ? 'ตรวจแล้ว ' + reports.length + ' ภาพ' : exportSizeInfo.textContent;
    getEl('review-status').textContent = scope + (count ? ' · ควรตรวจ ' + count + ' รายการ' : ' · ไม่พบปัญหาในรายการที่ตรวจ');
    for (const report of flagged) {
        if (report.title) L.DomUtil.create('h4', '', results).textContent = report.title;
        for (const issue of report.issues) {
            const button = L.DomUtil.create('button', '', results);
            const label = L.DomUtil.create('div', '', button);
            label.textContent = issue.text;
            if (issue.detail) L.DomUtil.create('small', '', label).textContent = issue.detail;
            L.DomUtil.create('span', '', button).textContent = issue.restricted ? 'ตรวจทิศ' : issue.movement ? 'ไปกรอก' :
                issue.resize ? 'ปรับขนาด' : issue.flow ? 'ดูตาราง' : issue.arrange ? 'จัดใหม่' : 'ดูจุด';
            button.onclick = async () => {
                reviewDialog.close();
                if (openJob) await openJob(report, issue);
                else locateReportIssue(issue);
            };
        }
    }
    getEl('review-guide').textContent = 'ตรวจจุดและวงที่เห็นในกรอบจากชั้นที่เปิดอยู่ · เตือนเมื่อตัวเลขหรือป้ายเล็กกว่า 8 pt บนกระดาษ หรือ 12 px ในภาพทั่วไป' +
        (flagged.some(r => r.issues.some(i => i.movement)) ? ' · ช่องว่างคือยังไม่มีปริมาณฐาน ส่วน 0 นับว่ากรอกแล้ว' : '');
    getEl('review-arrange').hidden = !!openJob || !flagged.some(r => r.issues.some(i => i.targets && !i.detail));
    if (!reviewDialog.open) reviewDialog.showModal();
    results.scrollTop = 0;
}
async function reviewFrame() {
    await document.fonts.ready;
    if (!exportLayout) return;
    layoutExportFrame();
    if (!getEl('export-run-btn').disabled) showReportReview([{ issues: refreshReportCount() }]);
}
reportCheck.onclick = reviewFrame;
getEl('review-arrange').onclick = () => {
    arrangeSurvey(true, true);
    reviewFrame();
};
reviewDialog.onclose = () => getEl('review-results').replaceChildren();

async function checkExportFrame(batch) {
    clearReportFocus();
    await document.fonts.ready;
    const dialog = getEl('crop-warning');
    let fitted = false;
    for (;;) {
        if (exportPanel.classList.contains('hidden') || getEl('export-run-btn').disabled) return false;
        layoutExportFrame();
        const outside = [];
        const { clipped, pairs, count, summary } = exportIssues(undefined, outside);
        const locate = outside[0];
        if (!clipped.length && !count) return true;
        getEl('crop-title').textContent = [count && 'ซ้อนกัน ' + count + ' คู่',
            clipped.length && 'แสดงไม่ครบ ' + clipped.length + ' รายการ'].filter(Boolean).join(' · ');
        getEl('crop-summary').hidden = count < 2;
        getEl('crop-summary').textContent = summary;
        const locked = activeLayout().lockManual && (markers.some(labelLockedFor) || tmc.serialize().some(d => d.positionLocked));
        getEl('crop-context').textContent = (batch ? getEl('batch-status').textContent + ' · ' : '') +
            (locate ? (batch ? 'กลับไปแก้มุมมองให้เห็นจุดสำรวจก่อนส่งออกทั้งชุด' : 'กดดูจุดเพื่อเลื่อนแผนที่ แล้วตรวจกรอบก่อนส่งออกอีกครั้ง') :
                fitted ? 'จัดแล้วแต่พื้นที่ยังไม่พอ ลองซูมเข้าหรือขยับป้ายและวง' : 'เมื่อจัดอัตโนมัติ ระบบจะตรวจซ้ำก่อนส่งออก') +
            (locked ? ' · ล็อกตำแหน่งที่ลากเองอยู่' : '') +
            (tmc.serialize().some(d => d.layoutLocked) ? ' · ปลดล็อกวงได้ในเมนูจัดแนววง' : '') +
            (batch ? ' · กลับไปแก้จะหยุดทั้งชุด' : '');
        getEl('crop-items').replaceChildren(...[...clipped, ...pairs].map(text => {
            const li = document.createElement('li');
            li.textContent = text;
            return li;
        }));
        const primary = dialog.querySelector('.export-btn-primary');
        primary.hidden = locate ? !!batch : fitted;
        primary.value = locate ? 'locate' : 'fit';
        primary.textContent = locate ? 'ดูจุดนอกกรอบ' : 'จัดให้อัตโนมัติ';
        dialog.returnValue = 'edit';
        dialog.showModal();
        await new Promise(resolve => dialog.addEventListener('close', resolve, { once: true }));
        if (dialog.returnValue === 'locate' && locate && !batch) {
            locateReportIssue(locate);
            return false;
        }
        if (dialog.returnValue !== 'fit') return dialog.returnValue === 'keep';
        arrangeSurvey(true, true);
        fitted = true;
    }
}

// Both PNG renderers derive print density from the screen. Set the selected
// paper density without decoding or recompressing the image data.
// https://www.w3.org/TR/png-3/#11pHYs
async function paperPng(blob, dpi) {
    const chunk = new Uint8Array(21);
    const data = new DataView(chunk.buffer);
    data.setUint32(0, 9);
    chunk.set([0x70, 0x48, 0x59, 0x73], 4); // pHYs
    const perMetre = Math.round(dpi / 0.0254);
    data.setUint32(8, perMetre);
    data.setUint32(12, perMetre);
    chunk[16] = 1;
    let crc = 0xffffffff;
    for (const byte of chunk.subarray(4, 17)) {
        crc ^= byte;
        for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
    data.setUint32(17, ~crc);
    // Replace an existing pHYs, or insert one before the first IDAT.
    let offset = 8;
    while (offset + 12 <= blob.size) {
        const header = new DataView(await blob.slice(offset, offset + 8).arrayBuffer());
        const type = String.fromCharCode(...new Uint8Array(header.buffer, 4));
        const next = offset + 12 + header.getUint32(0);
        if (type === 'pHYs' || type === 'IDAT') {
            return new Blob([blob.slice(0, offset), chunk, blob.slice(type === 'pHYs' ? next : offset)], { type: 'image/png' });
        }
        offset = next;
    }
    throw Error('อ่านข้อมูลภาพ PNG ไม่ได้');
}

async function runExport(batch = false, pdf = null) {
    if (flowJob) {
        showToast('กำลังคำนวณปริมาณรถตามถนน รอให้เสร็จหรือหยุดในแท็บปริมาณรถก่อนส่งออก');
        return;
    }
    if (missingRoads.size && await confirmPartialExport('ลูกศรตามถนนยังไม่ครบ',
        'ขาดเส้นทาง ' + missingRoads.size + ' คู่พิกัด ภาพจะมีเฉพาะลูกศรที่คำนวณสำเร็จ') !== 'continue') return;
    if (!await checkExportFrame(batch)) return;
    const mapEl = map.getContainer();
    const paperKey = exportPaper.value;
    const target = exportTargetPx();
    if (target && !validPixels(target.w, target.h)) return;
    const prev = { legend: legendVisible, labels: areLabelsVisible };
    const frameRect = target ? exportFrame.getBoundingClientRect() : null;
    const savedStyle = mapEl.getAttribute('style') || '';
    const savedView = { center: map.getCenter(), zoom: map.getZoom() };

    let extra = [];
    let fileName = 'map-capture.png';
    let savedPixelRatio = null;
    let returnToMap = false;
    try {
        loadingOverlay.classList.remove('hidden');
        controlsContainer.classList.add('hidden');
        document.body.classList.add('exporting');
        exportFrame.replaceChildren();
        // Count the original frame once, before the map shrinks and pans for capture.
        legendVisible = exportLegend.checked; updateLegend(frameRect);
        areLabelsVisible = exportLabels.checked; applyLabelVisibility();
        mapEl.classList.toggle('export-no-scale', !exportScale.checked);
        if (target) extra = makeExportControls({ title: exportTitle.value.trim(), north: exportNorth.checked, width: frameRect.width, mapOnly: !!pdf });
        await planOverlay.ready();
        let scale = 1;
        if (target) {
            // Shrink the map container onto the frame so exactly the framed area is captured.
            mapEl.style.position = 'fixed';
            mapEl.style.left = `${frameRect.left}px`;
            mapEl.style.top = `${frameRect.top}px`;
            mapEl.style.width = `${frameRect.width}px`;
            mapEl.style.height = `${frameRect.height}px`;
            map.invalidateSize({ pan: false });
            map.panBy([frameRect.left, frameRect.top], { animate: false });
            scale = target.w / frameRect.width;
            const stamp = projectFileName().replace('map-project-', '').replace('.json', '');
            fileName = target.dpi
                ? `map-${paperKey.slice(0, 2).toUpperCase()}${paperKey.endsWith('l') ? '-landscape' : '-portrait'}-${target.dpi}dpi-${stamp}.png`
                : `map-${target.w}x${target.h}-${stamp}.png`;
        }
        // Vector basemaps re-render at the export resolution, so map text stays sharp.
        const gl = currentLayer && currentLayer.isVectorBasemap ? currentLayer.getMaplibreMap() : null;
        if (gl && target) {
            savedPixelRatio = gl.getPixelRatio();
            await new Promise(resolve => {
                const timer = setTimeout(resolve, 10000);
                gl.once('idle', () => { clearTimeout(timer); resolve(); });
                gl.setPixelRatio(Math.min(scale * (window.devicePixelRatio || 1), 8));
                gl.triggerRepaint();
            });
        }
        const finished = await waitForTiles();
        if (!finished || failedBasemap()) {
            const action = await confirmPartialExport();
            if (action !== 'continue') {
                // The explicit back button exposes the basemap switcher. Escape keeps a PDF draft.
                returnToMap = action === 'cancel';
                dismissedMapWarning = false;
                refreshBasemapWarning();
                return;
            }
        }
        refreshLabelLinks();
        positionLegend(legendControl.getContainer());
        let blob = null;
        // Both renderers floor CSS dimensions multiplied by scale. Match the
        // requested PNG exactly even for fractional ratios and rounded frames.
        const size = target ? { width: (target.w + 1e-6) / scale, height: (target.h + 1e-6) / scale } : {};
        if (target && window.modernScreenshot) {
            // html2canvas mis-places SVG icons and transformed labels when scale != 1,
            // so paper exports use the browser's own rendering via modern-screenshot.
            try {
                blob = await modernScreenshot.domToBlob(mapEl, { scale, ...size, backgroundColor: '#ffffff', type: 'image/png' });
            } catch (err) {
                console.warn('modern-screenshot failed, falling back to html2canvas', err);
            }
        }
        if (!blob) {
            const canvas = await html2canvas(mapEl, { useCORS: true, logging: false, scale, ...size, backgroundColor: '#ffffff' });
            blob = await new Promise(res => canvas.toBlob(res, 'image/png'));
        }
        if (!blob) throw new Error('สร้างภาพไม่ได้');
        if (pdf) return await makePdfSheet(blob, pdf);
        if (target?.dpi) blob = await paperPng(blob, target.dpi);
        if (batch) return blob;
        downloadBlob(blob, fileName);
        if (target) showToast(`ส่งออกแล้ว ${target.w} × ${target.h} px`);
    } catch (err) {
        if (batch) throw err;
        console.error('Export failed', err);
        showToast('ส่งออกภาพไม่สำเร็จ ลองลดความละเอียดหรือเปลี่ยนแผนที่พื้นหลัง');
    } finally {
        extra.forEach(c => c.remove());
        if (savedPixelRatio !== null && currentLayer.isVectorBasemap) currentLayer.getMaplibreMap().setPixelRatio(savedPixelRatio);
        if (target) {
            mapEl.setAttribute('style', savedStyle);
            map.invalidateSize({ pan: false });
            map.setView(savedView.center, savedView.zoom, { reset: true });
        }
        mapEl.classList.remove('export-no-scale');
        legendVisible = prev.legend;
        areLabelsVisible = prev.labels; applyLabelVisibility();
        loadingOverlay.classList.add('hidden');
        controlsContainer.classList.remove('hidden');
        document.body.classList.remove('exporting');
        // Rebuild the interactive legend after leaving capture mode. Closing
        // a single PDF preview should return to the same editable frame.
        updateLegend();
        if (pdf && !batch && !returnToMap) layoutExportFrame();
        else closeExportPanel();
    }
}
getEl('export-run-btn').addEventListener('click', () => runExport());

// Use the SVG baseline so selection follows each rotated volume on the arrows.
function svgSearchRow(node, bounds, scale = 1, left = 0, top = 0) {
    const length = node.getNumberOfChars(), screen = node.getScreenCTM();
    if (!length || !screen) return;
    const a = node.getStartPositionOfChar(0).matrixTransform(screen);
    const b = node.getEndPositionOfChar(length - 1).matrixTransform(screen);
    const dx = b.x - a.x, dy = b.y - a.y;
    return { text: node.textContent.trim(), x: left + (a.x - bounds.left) * scale,
        y: top + (a.y - bounds.top) * scale, angle: Math.atan2(dy, dx),
        size: parseFloat(getComputedStyle(node).fontSize) * Math.hypot(screen.c, screen.d) * scale,
        width: Math.hypot(dx, dy) * scale };
}

function mapSearchRows() {
    const root = map.getContainer(), bounds = root.getBoundingClientRect();
    const items = [];
    // Keep the text with its own captured page, even when a batch later changes the live map.
    const selectors = ['.pin-label', '.tmc-art svg text', '.survey-legend-title', '.survey-legend-row > span',
        '.tmc-legend > b', '.tmc-legend > div', '.leaflet-control-scale-line', '.leaflet-control-attribution'];
    for (const node of root.querySelectorAll(selectors.join(','))) {
        const text = node.textContent.trim(), r = node.getBoundingClientRect();
        if (!text || !r.width || !r.height || node.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) === false) continue;
        if (r.left < bounds.left || r.right > bounds.right || r.top < bounds.top || r.bottom > bounds.bottom) continue;
        if (node instanceof SVGTextElement) {
            const row = svgSearchRow(node, bounds);
            if (row) items.push(row);
            continue;
        }
        const x = r.left - bounds.left;
        const size = Math.min(r.height * .76, r.width * 1.9);
        items.push({ text, x, y: r.top - bounds.top + (r.height + size * .68) / 2, size, width: r.width });
    }
    return { items, width: bounds.width };
}

// Preview and PDF share the same print image. Keep selectable text separately.
async function makePdfSheet(blob, { page, total, label, view, comparison }) {
    const mapImage = await createImageBitmap(blob);
    const framed = exportPaper.value !== 'screen';
    const paper = comparison ? comparison.paper :
        Object.hasOwn(PAPER_MM, exportPaper.value) ? exportPaper.value :
        (mapImage.width >= mapImage.height ? 'a4l' : 'a4p');
    const [mmW, mmH] = PAPER_MM[paper];
    const dpi = exportTargetPx()?.dpi || 200;
    const canvas = document.createElement('canvas');
    const figure = reportFigure.value.trim() || '1';
    const title = comparison?.title || (framed && exportTitle.value.trim()) || view || 'แผนที่จุดสำรวจ';
    const search = [], block = reportFrame.checked;
    const project = reportProject.value.trim();
    try {
        canvas.width = Math.round(mmW / 25.4 * dpi);
        canvas.height = Math.round(mmH / 25.4 * dpi);
        const ctx = canvas.getContext('2d', { alpha: false });
        // Use A4 points for layout and scale both the map and its margins on A3.
        const scale = Math.min(canvas.width, canvas.height) / 595;
        const w = canvas.width / scale, h = canvas.height / scale;
        const top = (project || !reportPreview.hidden ? 53 : 42) + (block ? 5 : 0);
        const bottom = block ? 70 : 32;
        const ratio = Math.min((w - 40) / mapImage.width, (h - top - bottom) / mapImage.height);
        const width = mapImage.width * ratio, height = mapImage.height * ratio;
        const x = (w - width) / 2, y = top + (h - top - bottom - height) / 2;
        const left = block ? 21 : Math.min(x, 62), right = w - left;
        const source = comparison ? { items: comparison.rows, width: mapImage.width } : mapSearchRows();
        const k = width / source.width;
        for (const row of source.items) search.push({ text: row.text, x: x + row.x * k, y: y + row.y * k,
            width: row.width * k, size: row.size * k, angle: row.angle });
        const navy = '#122e48', teal = '#08756e', slate = '#456075';
        const draw = (text, x, y, size, color, maxWidth, align = 'left', weight = 600) => {
            ctx.font = weight + ' ' + size + 'px Sarabun, sans-serif';
            ctx.fillStyle = color;
            ctx.textAlign = align;
            ctx.fillText(text, x, y, maxWidth);
            const width = Math.min(maxWidth, ctx.measureText(text).width);
            if (width > 0) search.push({ text, x: align === 'right' ? x - width : x, y, size, width });
        };
        ctx.scale(scale, scale);
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, w, h);
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(mapImage, x, y, width, height);
        ctx.strokeStyle = '#cbdae4';
        ctx.lineWidth = .6;
        ctx.strokeRect(x, y, width, height);
        let start = left;
        if (!reportPreview.hidden) {
            await reportPreview.decode();
            const k = Math.min(64 / reportPreview.naturalWidth, 28 / reportPreview.naturalHeight);
            const logoWidth = reportPreview.naturalWidth * k, logoHeight = reportPreview.naturalHeight * k;
            ctx.drawImage(reportPreview, left, top / 2 - logoHeight / 2, logoWidth, logoHeight);
            start += logoWidth + 10;
        } else {
            ctx.fillStyle = teal;
            ctx.fillRect(left, block ? 19 : 14, 3, top - (block ? 30 : 25));
            start += 10;
        }
        const figureWidth = Math.min(132, Math.max(75, (figure.length + 6) * 6));
        const titleWidth = right - start - figureWidth - 8;
        if (project) draw(project, start, top - 32, 9.5, teal, titleWidth);
        draw(title, start, project ? top - 12 : top / 2 + 8, 16, navy, titleWidth, 'left', 700);
        draw('รูปที่ ' + figure, right, top / 2 + 5, 12, navy, figureWidth, 'right');
        const date = new Date().toLocaleDateString('th-TH', { year: 'numeric', month: 'long', day: 'numeric' });
        const caption = [label, date].filter(Boolean).join('  ·  ');
        const footer = block ? h - 19 : h - 14;
        draw(caption, left, footer, 9.5, slate, right - left - 86, 'left', 500);
        draw('หน้า ' + page + ' / ' + total, right, footer, 10, teal, 80, 'right');
        if (block) {
            ctx.strokeStyle = navy;
            ctx.lineWidth = .8;
            ctx.strokeRect(11, 11, w - 22, h - 22);
            const columns = [
                ['company', 'บริษัท / หน่วยงาน', .36], ['author', 'ผู้จัดทำ', .23],
                ['reviewer', 'ผู้ตรวจสอบ', .23], ['drawing', 'เลขที่แบบ', .18]
            ];
            let col = 11;
            for (const [key, label, fraction] of columns) {
                const span = (w - 22) * fraction;
                ctx.fillStyle = '#f2f7fa';
                ctx.fillRect(col, h - 62, span, 32);
                ctx.strokeStyle = '#7993a7';
                ctx.lineWidth = .45;
                ctx.strokeRect(col, h - 62, span, 32);
                draw(label, col + 10, h - 51, 8, teal, span - 18);
                draw(getEl('report-' + key).value.trim() || '—', col + 10, h - 37, 10.5, navy, span - 18);
                col += span;
            }
        }
        const image = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', .98));
        if (!image) throw Error('สร้างหน้ารายงานไม่ได้ ลองลดความละเอียด');
        return { image, paper, dpi, title, figure, label, search };
    } finally {
        mapImage.close();
        canvas.width = canvas.height = 0;
    }
}

// The browser shapes the visible Thai text. Use the original Unicode order
// for selection and search, avoiding glyph substitutions such as sara am.
async function embedSearchFont(doc) {
    if (!window.fontkit) await loadScript('https://cdn.jsdelivr.net/npm/@pdf-lib/fontkit@1.1.1/dist/fontkit.umd.min.js');
    const res = await fetch('assets/fonts/Sarabun-Regular.ttf');
    if (!res.ok) throw Error('Sarabun');
    const bytes = await res.arrayBuffer();
    doc.registerFontkit(window.fontkit);
    const font = await doc.embedFont(bytes);
    const face = window.fontkit.create(new Uint8Array(bytes));
    return { font, face };
}

function addSearchText(page, rows, { font, face }) {
    const { beginText, endText, setFontAndSize, setTextMatrix, setTextRenderingMode,
        TextRenderingMode, showText, PDFHexString, pushGraphicsState, popGraphicsState } = PDFLib;
    const key = page.node.newFontDictionary(font.name, font.ref);
    const scale = Math.min(page.getWidth(), page.getHeight()) / 595;
    page.pushOperators(pushGraphicsState(), beginText(), setTextRenderingMode(TextRenderingMode.Invisible));
    for (const { text, x, y, size, width, angle = 0 } of rows) {
        const glyphs = [...text].map(c => face.glyphForCodePoint(c.codePointAt(0)));
        const natural = glyphs.reduce((sum, glyph) => sum + glyph.advanceWidth, 0) * size / face.unitsPerEm;
        if (!natural || !(width > 0)) continue;
        const codes = glyphs.map(glyph => glyph.id.toString(16).padStart(4, '0')).join('');
        const c = Math.cos(angle), s = Math.sin(angle);
        page.pushOperators(setFontAndSize(key, size * scale),
            setTextMatrix(c * width / natural, -s * width / natural, s, c, x * scale, page.getHeight() - y * scale),
            showText(PDFHexString.of(codes)));
    }
    page.pushOperators(endText(), popGraphicsState());
}

const pdfPreview = (() => {
    const dialog = getEl('pdf-preview'), image = getEl('pdf-image'), sheet = getEl('pdf-sheet');
    const select = getEl('pdf-page'), prev = getEl('pdf-prev'), next = getEl('pdf-next');
    const fit = getEl('pdf-fit'), save = getEl('pdf-save'), error = getEl('pdf-error');
    const saveLabel = save.querySelector('span');
    let pages = [];
    function zoom(expanded) {
        sheet.classList.toggle('zoomed', expanded);
        fit.setAttribute('aria-pressed', String(expanded));
        fit.textContent = expanded ? 'พอดีหน้า' : 'ขยาย';
        sheet.scrollTo(0, 0);
    }
    function display(index) {
        const item = pages[index];
        if (!item) return;
        select.selectedIndex = index;
        prev.disabled = index === 0;
        next.disabled = index === pages.length - 1;
        if (image.src) URL.revokeObjectURL(image.src);
        image.alt = ['รูปที่ ' + item.figure, item.title, item.label].filter(Boolean).join(' · ');
        image.src = URL.createObjectURL(item.image);
        const paper = item.paper.slice(0, 2).toUpperCase() + (item.paper.endsWith('l') ? ' แนวนอน' : ' แนวตั้ง');
        getEl('pdf-details').textContent = paper + ' · ' + item.dpi + ' dpi · ' + pages.length + ' หน้า';
        zoom(false);
    }
    select.onchange = () => display(select.selectedIndex);
    prev.onclick = () => display(select.selectedIndex - 1);
    next.onclick = () => display(select.selectedIndex + 1);
    fit.onclick = () => zoom(!sheet.classList.contains('zoomed'));
    getEl('pdf-close').onclick = () => dialog.close();
    dialog.onclose = () => {
        URL.revokeObjectURL(image.src);
        image.removeAttribute('src');
        select.replaceChildren();
        pages = [];
    };
    save.onclick = async () => {
        const job = pages;
        save.disabled = true;
        error.textContent = '';
        saveLabel.textContent = 'กำลังสร้าง PDF…';
        try {
            if (!window.PDFLib) await loadScript('https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js');
            const doc = await PDFLib.PDFDocument.create();
            doc.setTitle(job[0].title);
            doc.setCreator('Map Tools');
            const font = await embedSearchFont(doc);
            for (const item of job) {
                if (!dialog.open || job !== pages) return;
                const [width, height] = PAPER_MM[item.paper].map(mm => mm * 72 / 25.4);
                const picture = await doc.embedJpg(await item.image.arrayBuffer());
                const page = doc.addPage([width, height]);
                page.drawImage(picture, { x: 0, y: 0, width, height });
                addSearchText(page, item.search, font);
            }
            const bytes = await doc.save();
            if (!dialog.open || job !== pages) return;
            const size = new Set(job.map(item => item.paper.slice(0, 2).toUpperCase()));
            const name = 'MapTools-' + [...size].join('-') + '-' + job.length + '.pdf';
            downloadBlob(new Blob([bytes], { type: 'application/pdf' }), name);
        } catch (err) {
            if (job === pages) error.textContent = err.message === 'Sarabun' ? 'โหลดฟอนต์ไทยไม่ได้ ลองดาวน์โหลดอีกครั้ง' : window.PDFLib && window.fontkit
                ? 'สร้าง PDF ไม่สำเร็จ ลองลดจำนวนหน้าหรือความละเอียด'
                : 'โหลดเครื่องมือ PDF ไม่สำเร็จ ตรวจอินเทอร์เน็ตแล้วลองดาวน์โหลดอีกครั้ง';
        } finally {
            if (job === pages) resetSave();
        }
    };
    function resetSave() {
        save.disabled = false;
        saveLabel.textContent = 'ดาวน์โหลด PDF';
    }
    return items => {
        pages = items;
        error.textContent = '';
        resetSave();
        getEl('pdf-navigation').hidden = items.length === 1;
        select.replaceChildren(...items.map((_, i) => new Option('หน้า ' + (i + 1) + ' / ' + items.length, i)));
        display(0);
        dialog.showModal();
    };
})();
async function openComparisonPdf(blob, label, rows) {
    const comparison = { rows, title: 'เปรียบเทียบปริมาณจราจรก่อน–หลัง', paper: getEl('comparison-paper').value };
    const sheet = await makePdfSheet(blob, { page: 1, total: 1, label, comparison });
    pdfPreview([sheet]);
}
getEl('export-pdf').onclick = async () => {
    const sheet = await runExport(false, { page: 1, total: 1 });
    if (sheet) pdfPreview([sheet]);
};

function downloadBlob(blob, name) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

// --- Search Logic ---
// Accepts "13.7563, 100.5018" (as copied from Google Maps) or "13.7563 100.5018".
function parseLatLng(text) {
    const m = String(text).trim().match(/^\(?\s*(-?\d+(?:\.\d+)?)\s*[,\s]\s*(-?\d+(?:\.\d+)?)\s*\)?$/);
    if (!m) return null;
    const lat = parseFloat(m[1]), lng = parseFloat(m[2]);
    if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
    return L.latLng(lat, lng);
}

function canReplaceSearchPin(marker) {
    return marker.pointType === 'general' && !marker.pinId && !marker.radii.length &&
        !marker.labelOffset && !marker.pinOffset;
}

let pendingSearch;
function clearSearchResults() {
    pendingSearch?.abort();
    pendingSearch = null;
    searchStatus.textContent = '';
    searchChoices.replaceChildren();
}

function choosePlace(result, query) {
    clearSearchResults();
    const latlng = L.latLng(result.lat, result.lon);
    // Only replace an untouched search result once the user has chosen a location.
    const previous = searchResultMarker;
    if (previous && canReplaceSearchPin(previous)) {
        const index = markers.indexOf(previous);
        if (index > -1) markers.splice(index, 1);
        previous.circleLayerGroup.remove();
        previous.remove();
    }
    map.flyTo(latlng, 16);
    searchResultMarker = createMarkerFromData({
        labelText: String(result.display_name || query),
        markerColor: '#475569',
        latlng, radii: []
    });
    updateLegend();
    recordHistory();
    searchResultMarker.openPopup();
}

function performSearch() {
    clearSearchResults();
    const query = searchInput.value.trim();
    if (!query) return;

    const coord = parseLatLng(query);
    if (coord) {
        map.flyTo(coord, Math.max(map.getZoom(), 17));
        searchInput.blur();
        showCreateModal(coord);
        return;
    }

    searchStatus.textContent = 'กำลังค้นหา...';
    pendingSearch = new AbortController();
    const { signal } = pendingSearch;
    fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query)}&accept-language=th`, { signal })
    .then(response => {
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
        return response.json();
    })
    .then(data => {
        if (signal.aborted) return;
        const places = data.filter(place => String(place?.lat ?? '').trim() && String(place?.lon ?? '').trim() &&
            Math.abs(place.lat) <= 90 && Math.abs(place.lon) <= 180);
        if (places.length === 1) return choosePlace(places[0], query);
        searchStatus.textContent = places.length ? 'เลือกสถานที่จาก ' + places.length + ' ผลลัพธ์' : 'ไม่พบผลลัพธ์';
        for (const place of places) {
            const button = document.createElement('button');
            button.type = 'button';
            button.textContent = place.display_name || query;
            button.onclick = () => choosePlace(place, query);
            searchChoices.appendChild(button);
        }
    })
    .catch(err => {
        if (signal.aborted) return;
        console.error("Search error:", err);
        searchStatus.textContent = 'เกิดข้อผิดพลาดในการค้นหา';
    });
}

performSearchBtn.addEventListener('click', performSearch);
// Wait for keyup so Enter cannot also submit a newly focused coordinate editor.
searchInput.addEventListener('keyup', e => {
    if (e.key === 'Enter' && !e.isComposing) performSearch();
});
getEl('search-panel').addEventListener('keydown', e => {
    if (e.isComposing) return;
    if (e.key === 'Escape' && searchStatus.textContent) {
        e.preventDefault();
        e.stopPropagation();
        clearSearchResults();
        searchInput.focus();
        return;
    }
    if (!searchChoices.childElementCount || !['ArrowDown', 'ArrowUp'].includes(e.key)) return;
    e.preventDefault();
    const current = searchChoices.contains(e.target) ? e.target : null;
    const next = e.key === 'ArrowDown' ? current?.nextElementSibling || searchChoices.firstElementChild
        : current?.previousElementSibling || searchChoices.lastElementChild;
    next.focus();
});

// --- Drawing Logic ---
let activeDrawHandler = null;

const drawingStatus = getEl('drawing-status');
const finishDrawing = getEl('finish-drawing');

function showDrawingStatus(help, canFinish = false) {
    getEl('drawing-help').textContent = help;
    drawingStatus.hidden = false;
    finishDrawing.hidden = !canFinish;
    finishDrawing.disabled = true;
}
// Leaflet.draw's rectangle/circle handlers cancel touchstart at document level.
// Keep map gestures intact, but let touches on our toolbar produce normal clicks.
controlsContainer.addEventListener('touchstart', event => {
    if (activeDrawHandler) event.stopPropagation();
}, { passive: true });
// Polyline and polygon already add vertices on touchstart. A compatibility
// click on the freshly inserted last vertex would finish a line after two taps.
map.getContainer().addEventListener('touchend', event => {
    if (activeDrawHandler instanceof L.Draw.Polyline && event.cancelable) event.preventDefault();
}, { passive: false });
getEl('cancel-drawing').addEventListener('click', () => stopAllDrawing());
finishDrawing.addEventListener('click', () => activeDrawHandler?.completeShape());
map.on('draw:drawvertex', e => {
    const minimum = activeDrawHandler?.type === 'polygon' ? 3 : 2;
    finishDrawing.disabled = e.layers.getLayers().length < minimum;
});

function stopAllDrawing() {
    drawingStatus.hidden = true;
    planOverlay.finish();
    tmc.cancelPlacement();
    if (activeDrawHandler) {
        activeDrawHandler.disable();
        activeDrawHandler = null;
    }
    [drawPolylineBtn, drawPolygonBtn, drawCircleBtn, drawRectangleBtn, drawArrowBtn, addTextBtn].forEach(btn => btn.classList.remove('active'));
    isAddingText = false;
    L.DomUtil.removeClass(map._container, 'cursor-text-tool');
    if (typeof stopQuickPin === 'function') stopQuickPin();
}

function startDrawing(button, drawer) {
    stopAllDrawing();
    button.classList.add('active');
    activeDrawHandler = drawer;
    activeDrawHandler.enable();
    const canFinish = typeof drawer.completeShape === 'function';
    showDrawingStatus(button.textContent.trim() + (canFinish ? ' · แตะเพื่อวางจุด' : ' · ลากบนแผนที่'), canFinish);
    toolPanel.classList.add('hidden'); // Auto-close panel
}

drawPolylineBtn.addEventListener('click', function() {
    startDrawing(this, new L.Draw.Polyline(map, { shapeOptions: { color: '#3388ff', weight: 4 } }));
});

drawPolygonBtn.addEventListener('click', function() {
    startDrawing(this, new L.Draw.Polygon(map, { allowIntersection: false, showArea: true, shapeOptions: { color: '#f06eaa', weight: 4 } }));
});

drawCircleBtn.addEventListener('click', function() {
    startDrawing(this, new L.Draw.Circle(map, { shapeOptions: { color: '#f59e0b', weight: 4 } }));
});

drawRectangleBtn.addEventListener('click', function() {
    startDrawing(this, new L.Draw.Rectangle(map, { shapeOptions: { color: '#8b5cf6', weight: 4 } }));
});

drawArrowBtn.addEventListener('click', function() {
    startDrawing(this, new L.Draw.Polyline(map, { shapeOptions: { color: '#10b981', weight: 3 } }));
});

addTextBtn.addEventListener('click', function() {
    stopAllDrawing();
    isAddingText = true;
    showDrawingStatus('แตะแผนที่เพื่อวางข้อความ');
    this.classList.add('active');
    L.DomUtil.addClass(map._container, 'cursor-text-tool');
    toolPanel.classList.add('hidden');
});

map.on('click', function(e) {
    if (isAddingText) {
        stopAllDrawing();
        tempPinLatLng = e.latlng;
        textModalTitle.innerText = "เพิ่มข้อความ";
        textLabelInput.value = "";
        textActionsContainer.classList.add('hidden');
        newTextActionsContainer.classList.remove('hidden');
        textModal.classList.remove('hidden');
        textLabelInput.focus();
    }
});

cancelTextBtn.addEventListener('click', hideAllModals);
cancelNewTextBtn.addEventListener('click', hideAllModals);

const saveTextHandler = function() {
    const text = textLabelInput.value.trim();
    if (!text) return;

    if (textMarkerToEdit) {
        // Editing existing text marker
        textMarkerToEdit.labelText = text; // Store text for saving
        textMarkerToEdit.setIcon(textLabelIcon(text, textMarkerToEdit.rotation));
    } else {
        // Creating new text marker
        createTextLabel(tempPinLatLng, text, 0);
    }
    
    stopAllDrawing();
    hideAllModals();
};

saveTextBtn.addEventListener('click', saveTextHandler);
saveNewTextBtn.addEventListener('click', saveTextHandler);


deleteTextBtn.addEventListener('click', () => {
    if (textMarkerToEdit) {
        itemToDelete = { type: 'shape', layer: textMarkerToEdit };
        setDeleteConfirm('ข้อความ', textMarkerToEdit.labelText);
        deleteConfirmModal.classList.remove('hidden');
    }
});

rotateTextBtn.addEventListener('click', () => {
    if (textMarkerToEdit) {
        rotationSlider.value = textMarkerToEdit.rotation || 0;
        rotationValue.innerText = `${rotationSlider.value}°`;
        rotateModal.classList.remove('hidden');
    }
});

rotationSlider.addEventListener('input', () => {
    if (textMarkerToEdit) {
        const angle = rotationSlider.value;
        rotationValue.innerText = `${angle}°`;
        textMarkerToEdit.rotation = angle;
        textMarkerToEdit.setIcon(textLabelIcon(textMarkerToEdit.labelText, angle));
    }
});

closeRotateModalBtn.addEventListener('click', () => {
    rotateModal.classList.add('hidden');
    if (textModal.classList.contains('hidden')) textMarkerToEdit = null;
});


map.on('draw:created', function (e) {
    const type = e.layerType;
    const layer = e.layer;

    if (activeDrawHandler?.type === 'polyline' && drawArrowBtn.classList.contains('active')) {
        const latlngs = layer.getLatLngs();
        if (latlngs.length < 2) {
            drawnItems.addLayer(layer);
            addLayerContextMenu(layer);
            bindShapePopup(layer);
            return;
        }
        createArrowFromLine(layer);
    } else {
        drawnItems.addLayer(layer);
        addLayerContextMenu(layer);
        bindShapePopup(layer);
    }
    
    stopAllDrawing();
});

map.on('draw:drawstop', stopAllDrawing);

// --- Final UI Setup ---
// --- Vector basemaps (MapLibre, loaded only when first chosen) ---
// Rendered inside Leaflet via maplibre-gl-leaflet, so every drawing tool keeps working.
const MAPLIBRE_JS = 'https://cdn.jsdelivr.net/npm/maplibre-gl@5.24.1/dist/maplibre-gl.js';
const MAPLIBRE_CSS = 'https://cdn.jsdelivr.net/npm/maplibre-gl@5.24.1/dist/maplibre-gl.css';
const MAPLIBRE_LEAFLET_JS = 'https://cdn.jsdelivr.net/npm/@maplibre/maplibre-gl-leaflet@0.1.4/leaflet-maplibre-gl.js';
const OPENFREEMAP_ATTRIBUTION = '<a href="https://openfreemap.org" target="_blank">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/" target="_blank">OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a>';
const VERSATILES_ATTRIBUTION = '<a href="https://versatiles.org" target="_blank">VersaTiles</a> © <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a> contributors' +
    ' · <a href="https://esa-worldcover.org/en/data-access">ESA WorldCover 2021</a> (<a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>)';
// Free, no API key. OpenFreeMap: openfreemap.org; VersaTiles: versatiles.org.
const VECTOR_STYLES = {
    'Vector · Liberty (คมชัด)': { url: 'https://tiles.openfreemap.org/styles/liberty', attribution: OPENFREEMAP_ATTRIBUTION },
    'Vector · Bright': { url: 'https://tiles.openfreemap.org/styles/bright', attribution: OPENFREEMAP_ATTRIBUTION },
    'Vector · Colorful': { url: 'https://tiles.versatiles.org/assets/styles/colorful/style.json', attribution: VERSATILES_ATTRIBUTION },
    'Vector · Positron (สว่าง สบายตา)': { url: 'https://tiles.openfreemap.org/styles/positron', attribution: OPENFREEMAP_ATTRIBUTION },
    'Vector · Gray (เทา สบายตา)': { url: 'https://tiles.versatiles.org/assets/styles/gray/style.json', attribution: VERSATILES_ATTRIBUTION },
    'Vector · Gray Dark (มืด เทา)': { url: 'https://tiles.versatiles.org/assets/styles/gray-dark/style.json', attribution: VERSATILES_ATTRIBUTION },
    'Vector · Colorful Dark (มืด มีสี)': { url: 'https://tiles.versatiles.org/assets/styles/colorful-dark/style.json', attribution: VERSATILES_ATTRIBUTION }
    // OpenFreeMap "dark" and "fiord" were tried and left out: labels too faint to read on count-station maps.
};
let mapLibreLoading = null;

function loadScript(src) {
    return new Promise((resolve, reject) => {
        const el = document.createElement('script');
        el.src = src;
        el.onload = resolve;
        el.onerror = () => reject(new Error(`โหลดไม่สำเร็จ: ${src}`));
        document.head.appendChild(el);
    });
}

function ensureMapLibre() {
    if (window.maplibregl && L.maplibreGL) return Promise.resolve();
    if (!mapLibreLoading) {
        const css = document.createElement('link');
        css.rel = 'stylesheet';
        css.href = MAPLIBRE_CSS;
        document.head.appendChild(css);
        mapLibreLoading = loadScript(MAPLIBRE_JS).then(() => loadScript(MAPLIBRE_LEAFLET_JS));
        mapLibreLoading.catch(() => { mapLibreLoading = null; });
    }
    return mapLibreLoading;
}

// OpenMapTiles uses class, VersaTiles uses kind. Filter features rather than
// hiding a whole layer: one layer can draw both secondary and tertiary roads.
const vectorOriginals = new WeakMap();
const defaultVectorStyle = {};
function paintVectorStyle(gl, style = defaultVectorStyle) {
    const original = vectorOriginals.get(gl);
    if (!original?.layers || original.applied === style) return;
    const previous = original.applied;
    for (const layer of original.layers) {
        const { id, type, 'source-layer': source } = layer;
        const hiddenBy = ['poi', 'pois', 'public_transport', 'aerodrome_label'].includes(source) ? 'hidePoi' :
            ['building', 'buildings', 'addresses', 'housenumber'].includes(source) ? 'hideBuildings' : null;
        if (hiddenBy && previous[hiddenBy] !== style[hiddenBy]) {
            gl.setLayoutProperty(id, 'visibility', style[hiddenBy] ? 'none' : layer.layout?.visibility ?? null);
        }
        const road = ['transportation', 'transportation_name', 'streets', 'street_labels', 'street_polygons',
            'streets_polygons_labels'].includes(source) && !/rail|subway|cablecar|ferry|pier|airport/.test(id);
        if (road && previous.mainRoads !== style.mainRoads) {
            const field = source.startsWith('transportation') ? 'class' : 'kind';
            const major = ['match', ['get', field], ['motorway', 'trunk', 'primary', 'secondary'], true, false];
            const filter = layer.filter ? ['all', layer.filter, major] : major;
            gl.setFilter(id, style.mainRoads ? filter : layer.filter ?? null);
        }
        if (!['line', 'fill', 'background'].includes(type)) continue;
        let color;
        if (road && !/casing|:outline|:bridge/.test(id)) color = 'road';
        else if (id === 'landcover-water-area' ||
            (id !== 'land-glacier' && ['water', 'waterway', 'water_lines', 'water_polygons', 'ocean'].includes(source))) color = 'water';
        else if (id === 'background' || id === 'land-glacier' ||
            ['land', 'landcover', 'landuse', 'park', 'sites'].includes(source)) color = 'land';
        const property = type + '-color';
        if (color && previous[color] !== style[color] && layer.paint?.[property] != null) {
            gl.setPaintProperty(id, property, style[color] ?? layer.paint[property]);
        }
    }
    original.applied = style;
}
function syncVectorStyle() {
    getEl('vector-hint').hidden = !!currentLayer.isVectorBasemap;
    getEl('vector-style').hidden = !currentLayer.isVectorBasemap;
    if (!currentLayer.isVectorBasemap) return;
    const style = activeLayout().vectorStyle;
    getEl('vector-name').textContent = currentBaseMapName.replace(/^Vector · /, '').split(' (')[0];
    for (const [key, id] of Object.entries(vectorFlags)) getEl(id).checked = !!style?.[key];
    for (const key of vectorColors) {
        const input = getEl('vector-' + key), swatch = input.nextElementSibling;
        input.value = style?.[key] || input.defaultValue;
        swatch.style.backgroundColor = style?.[key] || '';
        swatch.textContent = style?.[key] ? '' : 'เดิม';
    }
    getEl('vector-reset').disabled = !style;
    paintVectorStyle(currentLayer.getMaplibreMap(), style);
}
function changeVectorStyle(patch) {
    if (exportLayout || study.busy) return;
    // Replace instead of mutating the settings shared with a saved frame.
    const style = patch && readVectorStyle({ ...mapLayout.vectorStyle, ...patch });
    if (style) mapLayout.vectorStyle = style;
    else delete mapLayout.vectorStyle;
    syncVectorStyle();
    recordHistory();
    autosaveNow();
}
for (const [key, id] of Object.entries(vectorFlags)) {
    getEl(id).onchange = event => changeVectorStyle({ [key]: event.target.checked });
}
for (const key of vectorColors) {
    getEl('vector-' + key).onchange = event => changeVectorStyle({ [key]: event.target.value });
}
getEl('vector-reset').onclick = () => changeVectorStyle(null);

// Show Thai names (fallback: local name) instead of "Latin + Thai" on two lines.
function useThaiLabels(glMap) {
    glMap.getStyle().layers.forEach(layer => {
        if (layer.type !== 'symbol') return;
        const tf = glMap.getLayoutProperty(layer.id, 'text-field');
        if (tf && JSON.stringify(tf).includes('name:latin')) {
            glMap.setLayoutProperty(layer.id, 'text-field', ['coalesce', ['get', 'name:th'], ['get', 'name']]);
        }
    });
}

function createVectorLayer(styleDef) {
    const layer = L.maplibreGL({
        style: styleDef.url,
        // Leaflet also needs this credit after the adapter destroys its GL map on removal.
        attributionControl: { customAttribution: styleDef.attribution },
        // needed so the WebGL canvas can be copied into exported images
        canvasContextAttributes: { preserveDrawingBuffer: true },
        preserveDrawingBuffer: true,
        maxCanvasSize: [16384, 16384]
    });
    layer.isVectorBasemap = true;
    return layer;
}

function attachVectorStyle(layer) {
    const gl = layer.getMaplibreMap && layer.getMaplibreMap();
    if (!gl || vectorOriginals.has(gl)) return;
    const original = { applied: defaultVectorStyle };
    vectorOriginals.set(gl, original);
    const apply = () => {
        if (original.layers || !gl.isStyleLoaded()) return;
        original.layers = gl.getStyle().layers;
        useThaiLabels(gl);
        paintVectorStyle(gl, activeLayout().vectorStyle);
    };
    gl.on('styledata', apply);
    gl.on('error', event => {
        if (currentLayer !== layer || (!event.tile && !event.sourceId && gl.isStyleLoaded())) return;
        vectorLoadFailed = true;
        refreshBasemapWarning();
    });
    gl.on('idle', () => {
        if (currentLayer === layer && gl.loaded() && gl.areTilesLoaded()) {
            vectorLoadFailed = false;
            refreshBasemapWarning();
        }
    });
    gl.on('load', apply);
    apply();
}

// The user's background choice belongs to this browser, even on an empty
// map. Saved report views and batch exports have their own backgrounds.
const basemapKey = 'map-tools-classic:basemap';
const availableBase = key => typeof key === 'string' && (Object.hasOwn(baseMaps, key) || Object.hasOwn(VECTOR_STYLES, key));
let currentBaseMapName = 'แผนที่ปกติ', basemapRequest = 0;
function rememberBasemap(name) {
    try { localStorage.setItem(basemapKey, name); }
    catch { /* Changing the map still works without persistent storage. */ }
}
function restoreBasemap() {
    let name;
    try { name = localStorage.getItem(basemapKey); }
    catch { return; }
    if (availableBase(name)) switchBaseMap(name, { remember: false });
}

async function switchBaseMap(name, { remember = true } = {}) {
    if (!availableBase(name)) return;
    const request = ++basemapRequest;
    layerPanel.classList.add('hidden');
    if (name === currentBaseMapName) {
        if (remember) rememberBasemap(name);
        return;
    }
    if (!Object.hasOwn(baseMaps, name)) {
        showToast('กำลังโหลดแผนที่ vector…');
        try {
            await ensureMapLibre();
            if (request !== basemapRequest) return;
            baseMaps[name] = createVectorLayer(VECTOR_STYLES[name]);
        } catch (err) {
            if (request !== basemapRequest) return;
            console.error(err);
            showToast('โหลดแผนที่ vector ไม่สำเร็จ ใช้แผนที่เดิมต่อ');
            return;
        }
    }
    // The GL adapter's resize handler reads its Leaflet map on the next frame.
    // Let it finish after a paper export before the batch removes this layer.
    if (currentLayer.isVectorBasemap) await new Promise(requestAnimationFrame);
    if (request !== basemapRequest) return;
    const next = baseMaps[name];
    try {
        map.addLayer(next);
    } catch (err) {
        console.error(err);
        showToast('เปิดแผนที่ไม่ได้ ใช้แผนที่เดิมต่อ');
        // Leaflet registers the layer before onAdd. If WebGL initialisation
        // failed, adapter 0.1.4 would call remove() on a missing GL map.
        if (next.isVectorBasemap && !next.getMaplibreMap()) {
            next.onRemove = () => next.getContainer()?.remove();
            delete baseMaps[name];
        }
        if (map.hasLayer(next)) map.removeLayer(next);
        return;
    }
    map.removeLayer(currentLayer);
    currentLayer = next;
    currentBaseMapName = name;
    dismissedMapWarning = false;
    vectorLoadFailed = false;
    if (remember) rememberBasemap(name);
    refreshBasemapWarning();
    if (currentLayer.isVectorBasemap) attachVectorStyle(currentLayer);
    syncVectorStyle();
    markCurrentBaseMap();
    getEl('map').classList.remove('light-mode', 'dark-mode');
}

// Basemap menu: grouped by use, preview thumbnail, current choice marked.
// Keys stay the internal basemap names; labels are the short names shown in the menu.
const BASEMAP_MENU = [
    { group: 'แผนที่ทั่วไป', items: [
        ['แผนที่ปกติ', 'OSM ปกติ', 'osm'],
        ['Vector · Liberty (คมชัด)', 'Liberty', 'liberty', true],
        ['Vector · Bright', 'Bright', 'bright', true],
        ['Vector · Colorful', 'Colorful', 'colorful', true]
    ] },
    { group: 'สว่าง สบายตา (เหมาะกับรายงาน)', items: [
        ['Vector · Positron (สว่าง สบายตา)', 'Positron', 'positron', true],
        ['Vector · Gray (เทา สบายตา)', 'Gray', 'gray', true]
    ] },
    { group: 'มืด', items: [
        ['Vector · Gray Dark (มืด เทา)', 'Gray Dark', 'gray-dark', true],
        ['Vector · Colorful Dark (มืด มีสี)', 'Colorful Dark', 'colorful-dark', true]
    ] },
    { group: 'ภาพถ่ายดาวเทียม', items: [
        ['ภาพถ่ายดาวเทียม', 'ดาวเทียม', 'satellite'],
        ['ภาพถ่ายดาวเทียม (Hybrid)', 'ดาวเทียม + ชื่อถนน', 'hybrid']
    ] },
    { group: 'อื่นๆ', items: [
        ['แผนที่ภูมิประเทศ', 'ภูมิประเทศ', 'topo'],
        ['แผนที่ Humanitarian (HOT)', 'Humanitarian', 'hot']
    ] }
];

function markCurrentBaseMap() {
    layerOptionsContainer.querySelectorAll('[data-basemap]').forEach(btn => {
        const on = btn.dataset.basemap === currentBaseMapName;
        btn.setAttribute('aria-pressed', String(on));
    });
}

BASEMAP_MENU.forEach(({ group, items }) => {
    const heading = document.createElement('p');
    heading.className = 'basemap-group';
    heading.textContent = group;
    layerOptionsContainer.appendChild(heading);
    const grid = document.createElement('div');
    grid.className = 'basemap-grid';
    items.forEach(([key, label, thumb, isVector]) => {
        if (!baseMaps[key] && !VECTOR_STYLES[key]) return;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'basemap-option';
        btn.dataset.basemap = key;
        btn.innerHTML = `<img src="assets/basemaps/${thumb}.jpg" alt="" width="160" height="88" loading="lazy">` +
            `<span class="basemap-name">${escapeHtml(label)}</span>` +
            (isVector ? '<span class="basemap-meta">vector · คมทุกซูม</span>' : '');
        btn.onclick = () => { closeSurveyTools(); switchBaseMap(key); };
        grid.appendChild(btn);
    });
    layerOptionsContainer.appendChild(grid);
});
markCurrentBaseMap();

// --- Initialize Color Picker ---
colorPickerInstance = new iro.ColorPicker('#color-picker-widget', { width: 190, color: "#fff", borderWidth: 2, borderColor: "#ddd" });

function setHexError(invalid) {
    const message = invalid ? 'กรอกรหัส HEX 3 หรือ 6 หลัก เช่น #abc หรือ #12ab34' : '';
    hexInput.setCustomValidity(message);
    hexInput.setAttribute('aria-invalid', String(invalid));
    const error = getEl('hex-error');
    if (error.textContent !== message) error.textContent = message;
    confirmColorBtn.disabled = invalid;
}

const updateInputs = (color) => {
    setHexError(false);
    const { hexString, rgb, hsl } = color;
    hexInput.value = hexString;
    rInput.value = rgb.r; gInput.value = rgb.g; bInput.value = rgb.b;
    hInput.value = Math.round(hsl.h); sInput.value = Math.round(hsl.s); lInput.value = Math.round(hsl.l);
};
colorPickerInstance.on('color:change', updateInputs);

const validHex = () => /^#?(?:[\da-f]{3}|[\da-f]{6})$/i.test(hexInput.value.trim());
hexInput.addEventListener('input', () => {
    // Allow a partial value while typing. Flag bad characters and excess digits immediately.
    if (confirmColorBtn.disabled || !/^#?[\da-f]{0,6}$/i.test(hexInput.value.trim())) setHexError(!validHex());
});
hexInput.addEventListener('change', () => {
    if (!validHex()) return setHexError(true);
    colorPickerInstance.color.set(hexInput.value.trim());
    updateInputs(colorPickerInstance.color);
});
for (const [space, inputs] of [['rgb', [rInput, gInput, bInput]], ['hsl', [hInput, sInput, lInput]]]) {
    inputs.forEach((input, index) => input.addEventListener('change', () => {
        const color = colorPickerInstance.color;
        if (input.value !== '' && input.validity.valid) {
            color[space] = { ...color[space], [space[index]]: input.valueAsNumber };
        }
        updateInputs(color);
    }));
}

// --- Initialize Preset Palette ---
presetColors.forEach(([color, name]) => {
    const swatch = document.createElement('button');
    swatch.type = 'button';
    swatch.setAttribute('aria-label', 'เลือกสี' + name + ' ' + color);
    swatch.className = 'preset-swatch';
    swatch.style.backgroundColor = color;
    swatch.dataset.color = color;
    presetPalette.appendChild(swatch);
});
presetPalette.addEventListener('click', (e) => {
    if (e.target.classList.contains('preset-swatch')) {
        colorPickerInstance.color.set(e.target.dataset.color);
        updateInputs(colorPickerInstance.color);
    }
});

// --- Legend (inside the map, so it is included in PNG export) ---
const legendControl = L.control({ position: 'bottomleft' });
legendControl.onAdd = function() {
    const div = L.DomUtil.create('div', 'survey-legend hidden');
    L.DomEvent.disableClickPropagation(div);
    L.DomEvent.disableScrollPropagation(div);
    return div;
};
legendControl.addTo(map);

// Fractions of the remaining space keep a legend anchored to the same edge
// when the paper, font, contents or viewport changes. A missing layout keeps
// Leaflet's original bottom-left placement and small-screen scrolling.
let legendLayout = null;
const defaultLegend = { x: 0, y: 1, size: 100 };
const legendSizer = getEl('legend-sizer'), legendSize = getEl('legend-size');
const activeLegendLayout = () => exportLayout ? exportLayout.legendLayout : legendLayout;
const visibleLegend = () => exportFrame.querySelector('.survey-legend') || legendControl.getContainer();
function readLegendLayout(value) {
    const { x, y, size } = value || {};
    if (![x, y].every(n => Number.isFinite(n) && n >= 0 && n <= 1) ||
        !Number.isInteger(size) || size < 50 || size > 200) return null;
    const layout = { x, y, size };
    if (value.scope === 'frame') layout.scope = 'frame';
    if (value.counts === false) layout.counts = false;
    if (value.columns === 2) layout.columns = 2;
    if (Number.isInteger(value.font) && value.font >= 10 && value.font <= 26) layout.font = value.font;
    if (typeof value.background === 'string' && /^#[0-9a-f]{6}$/i.test(value.background)) layout.background = value.background;
    if (Number.isInteger(value.opacity) && value.opacity >= 0 && value.opacity <= 100) layout.opacity = value.opacity;
    const name = text => typeof text === 'string' ? text.trim().slice(0, 60) : '';
    if (name(value.heading)) layout.heading = name(value.heading);
    if (Array.isArray(value.entries)) {
        const entries = new Map();
        for (const row of value.entries) {
            const id = row?.id;
            if (typeof id === 'string' && id.length <= 180 && (SURVEY_TYPE_ORDER.includes(id) || id === 'tmc' || id.startsWith('route:'))) {
                entries.set(id, { id, label: name(row.label) });
            }
        }
        if (entries.size) layout.entries = [...entries.values()];
    }
    return layout;
}
function setLegendLayout(layout) {
    if (exportLayout) exportLayout.legendLayout = layout;
    else legendLayout = layout;
}
function commitLegend(layout, redraw = false) {
    setLegendLayout(layout);
    if (redraw) renderLegend();
    else positionLegend(visibleLegend());
    scheduleReportCheck();
    if (!exportLayout) {
        recordHistory();
        autosaveNow();
    }
}
function positionLegend(div, layout = activeLegendLayout(), point) {
    getEl('export-legend-edit').disabled = !exportLegend.checked;
    if (!div) return;
    div.classList.remove('dark-legend');
    const framing = document.body.classList.contains('export-framing');
    const surface = div.parentElement === exportFrame ? exportFrame : map.getContainer();
    if (!layout) {
        div.removeAttribute('style');
        if (!framing) return;
        // Fit the default key only when the frame clips it or the footer covers it.
        const key = div.getBoundingClientRect(), frame = surface.getBoundingClientRect();
        const covered = [...surface.querySelectorAll('.leaflet-control-scale, .leaflet-control-attribution')].some(el => {
            const r = el.getBoundingClientRect();
            return r.width && key.right > r.left && key.bottom > r.top;
        });
        if (!covered && key.top >= frame.top && key.right <= frame.right) return;
        layout = defaultLegend;
    }
    const color = layout.background || '#ffffff';
    const [r, g, b] = color.match(/[0-9a-f]{2}/gi).map(n => parseInt(n, 16));
    const opacity = (layout.opacity ?? 95) / 100;
    const dark = opacity >= .5 && (r * .299 + g * .587 + b * .114) < 135;
    div.classList.toggle('dark-legend', dark);
    div.style.color = dark ? 'white' : '';
    div.style.backgroundColor = `rgba(${r},${g},${b},${opacity})`;
    div.style.fontSize = layout.font ? layout.font + 'px' : '';
    Object.assign(div.style, { position: 'absolute', width: 'max-content', margin: '0', bottom: 'auto',
        maxWidth: 'none', maxHeight: 'none', overflow: 'visible', transformOrigin: 'top left' });
    const parent = div.offsetParent;
    if (!parent) return;
    const area = surface.getBoundingClientRect(), origin = parent.getBoundingClientRect();
    const pad = Math.min(framing ? 10 : 6, area.width / 8, area.height / 8);
    let top = pad, bottom;
    if (framing) {
        const height = selector => surface.querySelector(selector)?.getBoundingClientRect().height || 0;
        bottom = Math.min(area.height * .6, Math.max(18, height('.leaflet-control-attribution') + height('.leaflet-control-scale') + 8));
    } else {
        const credit = map.attributionControl.getContainer().getBoundingClientRect();
        const dock = getEl('map-dock').getBoundingClientRect();
        top = Math.min(area.height / 3, Math.max(78, credit.top < area.height / 2 ? credit.bottom + 6 : 0));
        bottom = Math.min(area.height / 3, Math.max(84, dock.height ? area.bottom - dock.top + 6 : 0));
    }
    const width = area.width - 2 * pad, height = area.height - top - bottom;
    const base = document.body.classList.contains('export-small') ? Number(document.body.style.getPropertyValue('--report-scale')) : 1;
    const scale = Math.min(base * layout.size / 100, width / div.offsetWidth, height / div.offsetHeight);
    const dx = width - div.offsetWidth * scale, dy = height - div.offsetHeight * scale;
    if (point) {
        const fraction = (offset, span, fallback) => span < 1 ? fallback : Math.min(1, Math.max(0, offset / span));
        layout = { ...layout, x: fraction(point.x - area.left - pad, dx, layout.x), y: fraction(point.y - area.top - top, dy, layout.y) };
    }
    div.style.left = (area.left - origin.left - parent.clientLeft + pad + layout.x * dx) + 'px';
    div.style.top = (area.top - origin.top - parent.clientTop + top + layout.y * dy) + 'px';
    div.style.transform = `scale(${scale})`;
    return layout;
}
function resizeLegend() { positionLegend(visibleLegend()); }
window.addEventListener('resize', resizeLegend);
document.fonts.addEventListener('loadingdone', resizeLegend);
new ResizeObserver(resizeLegend).observe(map.attributionControl.getContainer());

function syncLegendSize() {
    legendSize.value = activeLegendLayout()?.size ?? 100;
    getEl('legend-percent').textContent = legendSize.value + '%';
}
legendSizer.addEventListener('beforetoggle', event => {
    if (event.newState === 'open') {
        syncLegendSize();
        syncLegendOptions();
        legendSizer.classList.toggle('above', visibleLegend().getBoundingClientRect().bottom > innerHeight / 2);
    }
});
const resizedLegend = () => ({ ...(activeLegendLayout() || defaultLegend), size: legendSize.valueAsNumber });
legendSize.oninput = () => {
    getEl('legend-percent').textContent = legendSize.value + '%';
    positionLegend(visibleLegend(), resizedLegend());
};
legendSize.onchange = () => commitLegend(resizedLegend());
getEl('legend-reset').onclick = () => { commitLegend(null, true); syncLegendSize(); syncLegendOptions(); };

// The preview is cloned, so delegate gestures from the two stable containers.
// Render the drag directly and commit only on release, even across autosaves.
for (const root of [legendControl.getContainer(), exportFrame]) {
    root.addEventListener('pointerdown', e => {
        const handle = e.target.closest('button.survey-legend-title');
        if (!handle || !e.isPrimary || e.button !== 0) return;
        const div = handle.parentElement, rect = div.getBoundingClientRect();
        const original = activeLegendLayout() || defaultLegend;
        let moved;
        handle.setPointerCapture(e.pointerId);
        handle.onpointermove = move => {
            if (move.pointerId !== e.pointerId) return;
            const dx = move.clientX - e.clientX, dy = move.clientY - e.clientY;
            if (!moved && Math.hypot(dx, dy) < 4) return;
            moved = positionLegend(div, original, { x: rect.left + dx, y: rect.top + dy });
        };
        handle.onpointerup = handle.onlostpointercapture = end => {
            if (end.pointerId !== e.pointerId) return;
            handle.onpointermove = handle.onpointerup = handle.onlostpointercapture = null;
            if (!moved || !handle.isConnected) return;
            if (end.type === 'pointerup') commitLegend(moved);
            else positionLegend(div);
        };
        handle.onclick = click => { if (moved && click.detail) click.preventDefault(); };
    });
    root.addEventListener('keydown', e => {
        if (!e.target.matches('button.survey-legend-title')) return;
        const step = e.shiftKey ? 20 : 5;
        const delta = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
        if (!delta) return;
        e.preventDefault();
        e.stopPropagation();
        const div = e.target.parentElement, rect = div.getBoundingClientRect();
        commitLegend(positionLegend(div, activeLegendLayout() || defaultLegend, { x: rect.left + delta[0], y: rect.top + delta[1] }));
    });
}

// The editor lists the whole project, including temporarily hidden entries.
// The rendered key filters those entries by layer and geographic anchor first.
function legendEntries(layout, area, editing = false) {
    const contains = point => !area || inArea(area, map.latLngToContainerPoint(point));
    const counts = new Map();
    for (const m of markers) {
        const type = m.pointType;
        if (type === 'general' || (!editing && hiddenLayers.has(type)) || !contains(m.getLatLng())) continue;
        counts.set(type, (counts.get(type) || 0) + 1);
    }
    const entries = SURVEY_TYPE_ORDER.filter(id => counts.has(id)).map(id =>
        ({ id, caption: SURVEY_TYPES[id].label, count: counts.get(id) }));
    const routes = new Map();
    drawnItems.eachLayer(layer => {
        if (!editing && !map.hasLayer(layer)) return;
        const caption = routingCaption(layer);
        if (!caption || (area && !routeInLegend(layer, area))) return;
        const color = safeColor(layer.options.color);
        const id = 'route:' + color + ':' + caption;
        routes.set(id, { id, caption, color, area: layer instanceof L.Polygon });
    });
    entries.push(...routes.values());
    const periods = editing ? tmc.count : tmc.legend(contains);
    if (periods) entries.push({ id: 'tmc', caption: 'ปริมาณจราจรทางแยก · คัน/ชม.', periods });
    const custom = new Map(layout?.entries?.map(({ id, label }, index) => [id, { label, index }]));
    for (const entry of entries) entry.label = custom.get(entry.id)?.label || '';
    const order = item => custom.get(item.id)?.index ?? custom.size;
    return entries.sort((a, b) => order(a) - order(b));
}

// A route can cross the frame even when both endpoints are outside it.
function routeInLegend(layer, area) {
    const bounds = L.bounds([area.left, area.top], [area.right, area.bottom]);
    const polygon = layer instanceof L.Polygon;
    function intersects(line) {
        if (Array.isArray(line[0])) return line.some(intersects);
        const points = line.map(point => map.latLngToContainerPoint(point));
        if (polygon) return L.PolyUtil.clipPolygon(points, bounds).length > 0;
        return points.some((point, i) => i > 0 && L.LineUtil.clipSegment(points[i - 1], point, bounds));
    }
    return intersects(layer.getLatLngs());
}

function appendLegendSymbol(row, item) {
    if (item.count) row.insertAdjacentHTML('beforeend', surveySymbolSvg(item.id, 20));
    else if (item.color) {
        const swatch = L.DomUtil.create('span', item.area ? 'contour-color' : 'route-color', row);
        swatch.style.background = item.color;
    } else L.DomUtil.create('span', '', row).textContent = 'TMC';
}

function renderLegend(frame) {
    const div = legendControl.getContainer();
    const layout = activeLegendLayout();
    const area = layout?.scope === 'frame' ? frame || (exportFrame.classList.contains('hidden')
        ? map.getContainer() : exportFrame).getBoundingClientRect() : null;
    const entries = legendEntries(layout, area);
    div.classList.toggle('hidden', !legendVisible || !entries.length);
    const heading = escapeHtml(layout?.heading || 'คำอธิบายสัญลักษณ์');
    const titleClass = 'survey-legend-title' + (layout?.heading || layout?.font ? ' legend-text' : '');
    div.innerHTML = document.body.classList.contains('exporting')
        ? `<div class="${titleClass}">${heading}</div>`
        : `<button type="button" class="${titleClass}" popovertarget="legend-sizer"
            title="ลากหรือใช้ปุ่มลูกศรเพื่อย้าย แตะเพื่อตั้งค่า" aria-label="คำอธิบายสัญลักษณ์ ใช้ปุ่มลูกศรเพื่อย้าย กดเพื่อตั้งค่า">
            ${heading}<i class="ph ph-sliders-horizontal" aria-hidden="true"></i></button>`;
    const rows = layout?.columns === 2 && entries.length > 1 ? L.DomUtil.create('div', 'legend-columns', div) : div;
    for (const item of entries) {
        if (item.id === 'tmc') {
            const key = L.DomUtil.create('div', 'tmc-legend', rows);
            L.DomUtil.create('b', '', key).textContent = item.label || item.caption;
            key.insertAdjacentHTML('beforeend', item.periods);
            continue;
        }
        const row = L.DomUtil.create('div', 'survey-legend-row', rows);
        appendLegendSymbol(row, item);
        L.DomUtil.create('span', item.label ? 'legend-text' : '', row).textContent = item.label || item.caption;
        if (item.count && layout?.counts !== false) {
            L.DomUtil.create('span', 'survey-legend-count', row).textContent = item.count + ' จุด';
        }
    }
    positionLegend(div);
    if (document.body.classList.contains('export-framing')) previewExport();
}

function updateLegend(frame) {
    syncSurveyLayers();
    if (!pointPanel.hidden) renderPoints();
    if (document.getElementById('empty-hint')) updateEmptyState();
    renderLegend(frame);
}

const legendFields = ['scope', 'counts', 'columns', 'font', 'background', 'opacity', 'heading'];
const legendField = key => getEl('legend-' + key);
function syncLegendOptions() {
    const layout = activeLegendLayout() || defaultLegend;
    legendField('scope').value = layout.scope || 'project';
    legendField('counts').checked = layout.counts !== false;
    legendField('columns').value = layout.columns || 1;
    legendField('font').value = layout.font || 14;
    legendField('background').value = layout.background || '#ffffff';
    legendField('opacity').value = layout.opacity ?? 95;
    getEl('legend-alpha').textContent = legendField('opacity').value + '%';
    legendField('heading').value = layout.heading || '';
    editLegendEntries(legendEntries(layout, null, true));
}
function legendChange(patch) {
    commitLegend(readLegendLayout({ ...(activeLegendLayout() || defaultLegend), ...patch }), true);
}
for (const key of legendFields) {
    const input = legendField(key);
    const value = () => key === 'counts' ? input.checked : ['columns', 'font', 'opacity'].includes(key) ?
        Number(input.value) : input.value;
    input.onchange = () => {
        if (key === 'font' && (!input.value || !input.checkValidity())) {
            input.value = activeLegendLayout()?.font || 14;
            return;
        }
        legendChange({ [key]: value() });
    };
    if (key === 'opacity' || key === 'background') input.oninput = () => {
        if (key === 'opacity') getEl('legend-alpha').textContent = input.value + '%';
        positionLegend(visibleLegend(), { ...(activeLegendLayout() || defaultLegend), [key]: value() });
    };
}
function editLegendEntries(entries) {
    const list = getEl('legend-entries');
    list.replaceChildren();
    const save = () => {
        // A different scenario may have entries absent here. Keep their original slots.
        const edited = entries.map(({ id, label }) => ({ id, label }));
        const visible = new Set(edited.map(row => row.id));
        let index = 0;
        const merged = (activeLegendLayout()?.entries || []).map(row => visible.has(row.id) ? edited[index++] : row);
        legendChange({ entries: merged.concat(edited.slice(index)) });
    };
    entries.forEach((entry, index) => {
        const row = L.DomUtil.create('div', '', list);
        appendLegendSymbol(row, entry);
        const input = L.DomUtil.create('input', '', row);
        input.maxLength = 60;
        input.dataset.entry = entry.id;
        input.placeholder = entry.caption;
        input.setAttribute('aria-label', 'ชื่อ ' + entry.caption);
        input.value = entry.label;
        input.onchange = () => { entry.label = input.value.trim(); save(); };
        for (const step of [-1, 1]) {
            const to = index + step;
            const button = L.DomUtil.create('button', '', row);
            button.type = 'button';
            button.disabled = !entries[to];
            button.textContent = step < 0 ? '↑' : '↓';
            button.setAttribute('aria-label', 'เลื่อน' + entry.caption + (step < 0 ? 'ขึ้น' : 'ลง'));
            button.onclick = () => {
                [entries[index], entries[to]] = [entries[to], entries[index]];
                save();
                editLegendEntries(entries);
                const target = list.children[to].querySelectorAll('button')[step < 0 ? 0 : 1];
                (target.disabled ? list.children[to].querySelector('input') : target).focus();
            };
        }
    });
}

toggleLegendBtn.setAttribute('aria-pressed', 'true');
toggleLegendBtn.addEventListener('click', () => {
    legendVisible = !legendVisible;
    toggleLegendBtn.setAttribute('aria-pressed', String(legendVisible));
    updateLegend();
    showToast(legendVisible ? 'แสดงคำอธิบายสัญลักษณ์' : 'ซ่อนคำอธิบายสัญลักษณ์');
});

// --- Survey index: keep rows linked to the current Leaflet objects, including after undo. ---
const pointPanel = getEl('point-panel');
const pointToggle = getEl('toggle-points');
const pointQuery = getEl('point-query');
const pointFilter = getEl('point-filter');
const pointRows = getEl('point-rows');
for (const type of SURVEY_TYPE_ORDER) {
    pointFilter.add(new Option(SURVEY_TYPES[type].label, type));
}

let selectedPoint = null;
function selectPoint(marker) {
    selectedPoint?.getElement()?.classList.remove('point-selected');
    selectedPoint = marker;
    marker?.getElement()?.classList.add('point-selected');
    const row = marker && getEl('point-' + L.stamp(marker));
    pointRows.querySelector('[aria-current]')?.removeAttribute('aria-current');
    if (row) {
        row.setAttribute('aria-current', 'true');
        row.scrollIntoView({ block: 'nearest' });
    }
}

function matchingPoints() {
    const query = pointQuery.value.trim().toLowerCase();
    return markers.filter(m => (!pointFilter.value || m.pointType === pointFilter.value)
        && displayName(m).toLowerCase().includes(query));
}

getEl('fit-results').onclick = () => {
    const matches = matchingPoints();
    if (!matches.length) return;
    for (const marker of matches) hiddenLayers.delete(marker.pointType);
    setPointPanel(false);
    updateLegend();
    map.fitBounds(L.latLngBounds(matches.map(m => m.getLatLng())), { padding: [60, 60], maxZoom: 17 });
};
getEl('csv-results').onclick = () => exportPointsCsv(matchingPoints());

function renderPoints() {
    const matches = matchingPoints();
    getEl('fit-results').disabled = getEl('csv-results').disabled = !matches.length;
    pointRows.replaceChildren();
    for (const marker of matches) {
        const row = pointRows.insertRow();
        row.id = 'point-' + L.stamp(marker);
        const button = document.createElement('button');
        button.textContent = displayName(marker) || 'หมุดไม่มีชื่อ';
        row.addEventListener('click', () => {
            if (hiddenLayers.delete(marker.pointType)) updateLegend();
            selectPoint(marker);
            const size = map.getSize();
            const panel = pointPanel.getBoundingClientRect();
            const zoom = Math.max(17, map.getZoom());
            const offset = panel.width >= size.x ? [0, panel.height / 2] : [-panel.right / 2, 0];
            map.setView(map.unproject(map.project(marker.getLatLng(), zoom).add(offset), zoom), zoom, { animate: false });
        });
        row.insertCell().append(button);
        row.insertCell().textContent = SURVEY_TYPES[marker.pointType].label;
    }
    getEl('point-count').textContent = `${matches.length} / ${markers.length} จุด`;
    getEl('point-empty').textContent = matches.length ? '' : markers.length ? 'ไม่พบจุดที่ตรงกัน' : 'ยังไม่มีจุดสำรวจ';
    selectPoint(matches.includes(selectedPoint) ? selectedPoint : null);
}

function setPointPanel(open) {
    if (open === !pointPanel.hidden) return;
    const restoreFocus = pointPanel.contains(document.activeElement);
    pointPanel.hidden = !open;
    pointToggle.setAttribute('aria-expanded', String(open));
    if (open) {
        stopAllDrawing();
        hideAllModals();
        closeFloatingPanels();
        renderPoints();
        pointQuery.focus();
    } else {
        selectPoint(null);
        if (restoreFocus) pointToggle.focus();
    }
    updateEmptyState();
}
pointToggle.addEventListener('click', () => setPointPanel(pointPanel.hidden));
getEl('close-points').addEventListener('click', () => setPointPanel(false));
pointQuery.addEventListener('input', renderPoints);
pointFilter.addEventListener('change', renderPoints);

// --- CSV export of points (UTF-8 with BOM so Excel shows Thai correctly) ---
function csvCell(value) {
    const text = String(value ?? '');
    return /[",;\t\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function pointCsvText(value) {
    const text = String(value ?? '');
    // Excel reads a leading tab inside a quoted field as text. The point
    // importer trims that guard, so repeated exports don't change the value.
    const guard = /^[\s\p{Cf}\p{Cc}]*[=+\-@＝＋－＠]/u.test(text);
    return guard ? '\t' + text : text;
}

function exportPointsCsv(points = markers) {
    if (points.length === 0) { showToast('ยังไม่มีหมุดให้ส่งออก'); return; }
    const rows = points.slice().sort((a, b) => {
        const ta = SURVEY_TYPE_ORDER.indexOf(normalizeType(a.pointType));
        const tb = SURVEY_TYPE_ORDER.indexOf(normalizeType(b.pointType));
        if (ta !== tb) return (ta === 0 ? 99 : ta) - (tb === 0 ? 99 : tb);
        return String(a.code || a.labelText).localeCompare(String(b.code || b.labelText), 'th', { numeric: true });
    }).map(m => {
        const ll = m.getLatLng();
        return [pointCsvText(m.code), SURVEY_TYPES[normalizeType(m.pointType)].label, pointCsvText(m.labelText),
            ll.lat.toFixed(6), ll.lng.toFixed(6), m.radii.map(r => r.distance).join('; ')];
    });
    const header = ['รหัส', 'ประเภท', 'ชื่อ/รายละเอียด', 'ละติจูด', 'ลองจิจูด', 'รัศมี (ม.)'];
    const csv = '\uFEFF' + [header, ...rows].map(r => r.map(csvCell).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = projectFileName().replace('map-project', 'survey-points').replace('.json', '.csv');
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}
exportCsvBtn.addEventListener('click', () => exportPointsCsv());

// --- CSV import (appends points; columns matched by Thai or English header names) ---
function parseCsv(text, separator) {
    text = text.replace(/^﻿/, '');
    const firstLine = text.split(/\r?\n/, 1)[0];
    const delim = separator || ((firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ';' : ',');
    const rows = [];
    let row = [], field = '', inQuotes = false;
    for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (inQuotes) {
            if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
            else if (ch === '"') inQuotes = false;
            else field += ch;
        } else if (ch === '"') inQuotes = true;
        else if (ch === delim) { row.push(field); field = ''; }
        else if (ch === '\n' || ch === '\r') {
            if (ch === '\r' && text[i + 1] === '\n') i++;
            row.push(field); rows.push(row); row = []; field = '';
        } else field += ch;
    }
    if (inQuotes && separator !== undefined) throw Error('เครื่องหมายคำพูดในตารางไม่ครบคู่');
    if (field !== '' || row.length) { row.push(field); rows.push(row); }
    return rows.filter(r => r.some(c => String(c).trim() !== ''));
}

const CSV_HEADER_ALIASES = {
    code: ['รหัส', 'รหัสจุด', 'code', 'id', 'station'],
    type: ['ประเภท', 'type', 'category'],
    name: ['ชื่อ/รายละเอียด', 'ชื่อ', 'รายละเอียด', 'name', 'label', 'description'],
    lat: ['ละติจูด', 'lat', 'latitude', 'y'],
    lng: ['ลองจิจูด', 'lng', 'lon', 'long', 'longitude', 'x'],
    radius: ['รัศมี (ม.)', 'รัศมี', 'radius', 'radii', 'radius (m)']
};

function typeFromCsv(typeText, code) {
    const t = String(typeText || '').trim().toLowerCase();
    for (const key of SURVEY_TYPE_ORDER) {
        if (t && (t === key || t === SURVEY_TYPES[key].label.toLowerCase())) return key;
    }
    if (t.includes('ไม่มีสัญญาณ') || t.includes('unsignal')) return 'tmc_unsignal';
    if (t.includes('สัญญาณไฟ') || t.includes('signal')) return 'tmc_signal';
    if (t.includes('กลับรถ') || t.includes('u-turn') || t.includes('uturn')) return 'uturn';
    if (t.includes('คนเดิน') || t.includes('pedestrian')) return 'ped';
    if (t.includes('od')) return 'od';
    if (t.includes('ช่วงถนน') || t.includes('link')) return 'mb';
    const prefix = String(code || '').trim().toUpperCase().split('-')[0];
    const byPrefix = { TMC: 'tmc_signal', UT: 'uturn', MB: 'mb', PC: 'ped', OD: 'od' };
    return byPrefix[prefix] || 'general';
}

function confirmDuplicateCodes(duplicates) {
    const dialog = getEl('csv-duplicates');
    const codes = [...new Set(duplicates.map(p => p.code.toUpperCase()))];
    getEl('duplicate-summary').textContent = `ซ้ำกับจุดบนแผนที่หรือแถวก่อนหน้าในไฟล์ ${duplicates.length} แถว (${codes.length} รหัส)`;
    getEl('duplicate-codes').textContent = codes.join(', ');
    dialog.returnValue = 'cancel';
    dialog.showModal();
    return new Promise(resolve => {
        dialog.addEventListener('close', () => resolve(dialog.returnValue), { once: true });
    });
}

// Excel's legacy Thai CSV has no encoding marker. Prefer valid UTF-8
// (including BOM) and decode the original bytes again only on failure.
async function readTableText(file) {
    const bytes = await file.arrayBuffer();
    try {
        return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
        return new TextDecoder('windows-874', { fatal: true }).decode(bytes);
    }
}

async function importPointsCsv(text) {
    const rows = parseCsv(text);
    if (rows.length < 2) { showToast('ไฟล์ CSV ไม่มีข้อมูล'); return; }
    const header = rows[0].map(h => String(h).trim().toLowerCase());
    const col = {};
    Object.entries(CSV_HEADER_ALIASES).forEach(([key, names]) => {
        col[key] = header.findIndex(h => names.includes(h));
    });
    if (col.lat < 0 || col.lng < 0) { showToast('ไม่พบคอลัมน์ละติจูด/ลองจิจูด (lat, lng)'); return; }
    const reserved = new Set(markers.map(m => m.code.trim().toUpperCase()).filter(Boolean));
    const pending = [];
    let skipped = 0;
    rows.slice(1).forEach(r => {
        const lat = parseFloat(String(r[col.lat] ?? '').replace(/\s/g, ''));
        const lng = parseFloat(String(r[col.lng] ?? '').replace(/\s/g, ''));
        if (!isFinite(lat) || !isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) { skipped++; return; }
        const code = col.code >= 0 ? String(r[col.code] ?? '').trim() : '';
        const type = typeFromCsv(col.type >= 0 ? r[col.type] : '', code);
        const key = code.toUpperCase();
        const duplicate = !!key && reserved.has(key);
        if (key) reserved.add(key);
        pending.push({ r, lat, lng, code, type, duplicate });
    });
    const duplicates = pending.filter(p => p.duplicate);
    const choice = duplicates.length ? await confirmDuplicateCodes(duplicates) : 'all';
    if (choice === 'cancel') return;

    let added = 0;
    const bounds = L.latLngBounds([]);
    for (const { r, lat, lng, code, type, duplicate } of pending) {
        if (duplicate && choice === 'skip') continue;
        // Reserve explicit codes even if their rows appear later in the file.
        const assigned = code || nextCode(SURVEY_TYPES[type].prefix, null, reserved);
        const radii = col.radius >= 0
            ? String(r[col.radius] ?? '').split(/[;|\/]/).map(v => parseFloat(v)).filter(v => v > 0)
                .map((d, i) => ({ id: Date.now() + added * 100 + i, distance: d, color: '#3388ff' }))
            : [];
        createMarkerFromData({
            labelText: col.name >= 0 ? String(r[col.name] ?? '').trim() : '',
            markerColor: type === 'general' ? '#2563eb' : SURVEY_TYPES[type].color,
            pointType: type,
            code: type === 'general' ? '' : assigned,
            latlng: L.latLng(lat, lng),
            radii
        });
        bounds.extend([lat, lng]);
        added++;
    }
    updateLegend();
    // Complete the fit before a point-list click can request another zoom.
    if (bounds.isValid()) map.fitBounds(bounds, { padding: [60, 60], maxZoom: 17, animate: false });
    clearTimeout(historyTimer);
    recordHistory();
    showToast(`นำเข้า ${added} จุด${skipped ? ` (ข้าม ${skipped} แถวที่พิกัดไม่ถูกต้อง)` : ''}` +
        (choice === 'skip' ? ` · ข้ามรหัสซ้ำ ${duplicates.length} แถว` : ''));
}

const importCsvInput = getEl('import-csv-input');
getEl('import-csv-btn').addEventListener('click', () => importCsvInput.click());
importCsvInput.addEventListener('change', async event => {
    const file = event.target.files[0];
    if (!file) return;
    importCsvInput.value = '';
    try { await importPointsCsv(await readTableText(file)); }
    catch (err) { console.error(err); showToast('อ่านไฟล์ CSV ไม่สำเร็จ'); }
});

// --- KML export (Google Earth / Google My Maps) ---
function xmlEscape(v) {
    return String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function kmlColor(hex, alpha = 'ff') {
    const h = safeColor(hex, '#3388ff').replace('#', '');
    const full = h.length === 3 ? h.split('').map(c => c + c).join('') : h.slice(0, 6);
    return alpha + full.slice(4, 6) + full.slice(2, 4) + full.slice(0, 2); // aabbggrr
}
function circleRing(center, radiusM, steps = 72) {
    const R = 6378137, lat = center.lat * Math.PI / 180, lng = center.lng * Math.PI / 180, d = radiusM / R;
    const pts = [];
    for (let i = 0; i <= steps; i++) {
        const brg = 2 * Math.PI * i / steps;
        const lat2 = Math.asin(Math.sin(lat) * Math.cos(d) + Math.cos(lat) * Math.sin(d) * Math.cos(brg));
        const lng2 = lng + Math.atan2(Math.sin(brg) * Math.sin(d) * Math.cos(lat), Math.cos(d) - Math.sin(lat) * Math.sin(lat2));
        pts.push(`${(lng2 * 180 / Math.PI).toFixed(7)},${(lat2 * 180 / Math.PI).toFixed(7)},0`);
    }
    return pts.join(' ');
}
function coordsOf(latlngs) { return latlngs.map(ll => `${ll.lng.toFixed(7)},${ll.lat.toFixed(7)},0`).join(' '); }

function exportKml() {
    if (markers.length === 0 && drawnItems.getLayers().length === 0) { showToast('ยังไม่มีข้อมูลให้ส่งออก'); return; }
    const styles = [], folders = [];
    const typesUsed = [...SURVEY_TYPE_ORDER.slice(1), 'general'].filter(t => markers.some(m => normalizeType(m.pointType) === t));
    typesUsed.forEach(t => {
        const pins = markers.filter(m => normalizeType(m.pointType) === t);
        const placemarks = pins.map((m, i) => {
            const color = t === 'general' ? m.markerColor : SURVEY_TYPES[t].color;
            const styleId = `s-${t}-${i}`;
            styles.push(`<Style id="${styleId}"><IconStyle><color>${kmlColor(color)}</color><scale>1.1</scale><Icon><href>https://maps.google.com/mapfiles/kml/paddle/wht-blank.png</href></Icon></IconStyle><LabelStyle><scale>0.9</scale></LabelStyle></Style>`);
            const ll = m.getLatLng();
            const name = displayName(m) || SURVEY_TYPES[t].label;
            const desc = `ประเภท: ${SURVEY_TYPES[t].label}${m.radii.length ? `\nรัศมี: ${m.radii.map(r => r.distance + ' ม.').join(', ')}` : ''}`;
            const rings = m.radii.map(r => `<Placemark><name>${xmlEscape(name)} · ${r.distance} ม.</name><Style><LineStyle><color>${kmlColor(r.color)}</color><width>2</width></LineStyle><PolyStyle><color>${kmlColor(r.color, '33')}</color></PolyStyle></Style><Polygon><outerBoundaryIs><LinearRing><coordinates>${circleRing(ll, r.distance)}</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>`).join('');
            return `<Placemark><name>${xmlEscape(name)}</name><description>${xmlEscape(desc)}</description><styleUrl>#${styleId}</styleUrl><Point><coordinates>${ll.lng.toFixed(7)},${ll.lat.toFixed(7)},0</coordinates></Point></Placemark>${rings}`;
        }).join('');
        folders.push(`<Folder><name>${xmlEscape(SURVEY_TYPES[t].label)} (${pins.length})</name>${placemarks}</Folder>`);
    });
    const shapes = [];
    drawnItems.eachLayer(layer => {
        if (layer.isTextLabel) {
            const ll = layer.getLatLng();
            shapes.push(`<Placemark><name>${xmlEscape(layer.labelText)}</name><Style><IconStyle><scale>0</scale></IconStyle></Style><Point><coordinates>${ll.lng.toFixed(7)},${ll.lat.toFixed(7)},0</coordinates></Point></Placemark>`);
            return;
        }
        const line = layer.isArrow ? layer.getLayers().find(l => l instanceof L.Polyline) : layer;
        const color = line.options.color;
        const style = `<Style><LineStyle><color>${kmlColor(color)}</color><width>3</width></LineStyle><PolyStyle><color>${kmlColor(color, '33')}</color></PolyStyle></Style>`;
        if (line instanceof L.Circle) {
            shapes.push(`<Placemark><name>วงกลม ${Math.round(line.getRadius())} ม.</name>${style}<Polygon><outerBoundaryIs><LinearRing><coordinates>${circleRing(line.getLatLng(), line.getRadius())}</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>`);
        } else if (line instanceof L.Polygon) {
            const rings = line.getLatLngs().map((ring, i) => {
                const tag = i === 0 ? 'outerBoundaryIs' : 'innerBoundaryIs';
                return `<${tag}><LinearRing><coordinates>${coordsOf([...ring, ring[0]])}</coordinates></LinearRing></${tag}>`;
            });
            shapes.push(`<Placemark><name>รูปหลายเหลี่ยม</name>${style}<Polygon>${rings.join('')}</Polygon></Placemark>`);
        } else if (line instanceof L.Polyline) {
            shapes.push(`<Placemark><name>${layer.isArrow ? 'ลูกศร' : 'เส้น'}</name>${style}<LineString><tessellate>1</tessellate><coordinates>${coordsOf(line.getLatLngs())}</coordinates></LineString></Placemark>`);
        }
    });
    if (shapes.length) folders.push(`<Folder><name>รูปทรงและข้อความ (${shapes.length})</name>${shapes.join('')}</Folder>`);
    const kml = `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${xmlEscape(exportTitle.value.trim() || 'Map Tools')}</name>${styles.join('')}${folders.join('')}</Document></kml>`;
    const url = URL.createObjectURL(new Blob([kml], { type: 'application/vnd.google-earth.kml+xml' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = projectFileName().replace('map-project', 'map').replace('.json', '.kml');
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}
getEl('export-kml-btn').addEventListener('click', exportKml);

// --- Quick pin mode: click the map repeatedly to drop pins of one type ---
let quickPinActive = false;
const quickBar = document.createElement('div');
quickBar.id = 'quick-pin-bar';
quickBar.className = 'hidden';
quickBar.setAttribute('role', 'toolbar');
quickBar.innerHTML = `
    <span class="quick-pin-title">ปักหมุดเร็ว</span>
    <label class="sr-only" for="quick-pin-type">ประเภทจุด</label>
    <select id="quick-pin-type"></select>
    <span aria-live="polite" id="quick-pin-next" class="quick-pin-next"></span>
    <button id="quick-pin-done" type="button">หยุดปักหมุด</button>`;
document.body.appendChild(quickBar);
const quickPinType = getEl('quick-pin-type'), quickPinNext = getEl('quick-pin-next'), quickPinDone = getEl('quick-pin-done');
SURVEY_TYPE_ORDER.forEach(key => {
    const opt = document.createElement('option');
    opt.value = key;
    opt.textContent = SURVEY_TYPES[key].label;
    quickPinType.appendChild(opt);
});

function updateQuickNext() {
    const type = normalizeType(quickPinType.value);
    const code = nextCode(SURVEY_TYPES[type].prefix);
    quickPinNext.textContent = code ? `ถัดไป: ${code}` : 'แตะแผนที่เพื่อปักหมุด';
}

function startQuickPin() {
    stopAllDrawing();
    hideContextMenu();
    quickPinActive = true;
    quickPinType.value = lastPointType ?? 'tmc_signal';
    updateQuickNext();
    quickBar.classList.remove('hidden');
    quickPinBtn.setAttribute('aria-pressed', 'true');
    L.DomUtil.addClass(map.getContainer(), 'cursor-quick-pin');
    toolPanel.classList.add('hidden');
    if (document.getElementById('empty-hint')) updateEmptyState();
}

function stopQuickPin() {
    if (!quickPinActive) return;
    quickPinActive = false;
    quickBar.classList.add('hidden');
    quickPinBtn.setAttribute('aria-pressed', 'false');
    L.DomUtil.removeClass(map.getContainer(), 'cursor-quick-pin');
    if (document.getElementById('empty-hint')) updateEmptyState();
}

quickPinType.addEventListener('change', () => { lastPointType = normalizeType(quickPinType.value); updateQuickNext(); });
quickPinDone.addEventListener('click', stopQuickPin);

map.on('click', function(e) {
    if (!quickPinActive) return;
    const type = normalizeType(quickPinType.value);
    createMarkerFromData({
        labelText: '',
        markerColor: type === 'general' ? selectedColor : SURVEY_TYPES[type].color,
        pointType: type,
        code: nextCode(SURVEY_TYPES[type].prefix),
        latlng: e.latlng,
        radii: []
    });
    lastPointType = type;
    updateLegend();
    updateQuickNext();
    clearTimeout(historyTimer);
    recordHistory(); // each quick pin is its own undo step
});

const quickPinBtn = getEl('quick-pin-btn');
quickPinBtn.addEventListener('click', () => (quickPinActive ? stopQuickPin() : startQuickPin()));

// --- Undo / Redo (snapshot history of the whole project) ---
const HISTORY_LIMIT = 100;
let historyStack = [];
let historyIndex = -1;
let historyTimer = null;
const undoBtn = getEl('undo-btn'), redoBtn = getEl('redo-btn');

function projectSnapshot() {
    const data = serializeProject();
    // Share the immutable image string across history steps.
    const image = data.survey.plan?.src;
    if (image) data.survey.plan = { ...data.survey.plan, src: undefined };
    return { image, json: JSON.stringify({ markers: data.markers, shapes: data.shapes, survey: data.survey }) };
}

function currentSnapshotMatches(snap) {
    const current = historyStack[historyIndex];
    return current?.json === snap.json && current.image === snap.image;
}

function updateHistoryButtons() {
    undoBtn.disabled = historyIndex <= 0;
    redoBtn.disabled = historyIndex >= historyStack.length - 1;
}

function recordHistory() {
    if (study.busy) return;
    clearTimeout(historyTimer);
    historyTimer = null;
    const snap = projectSnapshot();
    if (currentSnapshotMatches(snap)) return;
    historyStack = historyStack.slice(0, historyIndex + 1);
    historyStack.push(snap);
    if (historyStack.length > HISTORY_LIMIT) historyStack.shift();
    historyIndex = historyStack.length - 1;
    updateHistoryButtons();
}

function recordHistorySoon() {
    clearTimeout(historyTimer);
    historyTimer = setTimeout(recordHistory, 120);
}

function restoreHistory(index) {
    if (index < 0 || index >= historyStack.length) return;
    clearTimeout(historyTimer);
    historyTimer = null;
    stopAllDrawing();
    hideAllModals();
    hideContextMenu();
    historyIndex = index;
    const snapshot = historyStack[index];
    const data = JSON.parse(snapshot.json);
    if (snapshot.image) data.survey.plan.src = snapshot.image;
    loadProject(data);
    // Store the re-serialised form so a no-op comparison never discards the redo stack.
    historyStack[index] = projectSnapshot();
    updateHistoryButtons();
    if (quickPinActive) updateQuickNext();
}

function undo() {
    recordHistory(); // capture any change not yet recorded
    restoreHistory(historyIndex - 1);
}
function redo() { restoreHistory(historyIndex + 1); }

undoBtn.addEventListener('click', undo);
redoBtn.addEventListener('click', redo);

// Any finished interaction may have changed the project; the snapshot comparison
// decides whether a history step is actually recorded.
['mouseup', 'touchend', 'keyup', 'change'].forEach(evt => document.addEventListener(evt, recordHistorySoon, true));
map.on('draw:created draw:edited draw:deleted', recordHistorySoon);

document.addEventListener('keydown', (e) => {
    const target = e.target;
    const typing = target && (target.matches?.('input:not([type=range]), textarea, select') || target.isContentEditable);
    if (typing || study.busy || exportLayout || document.querySelector('dialog[open]') || !(e.ctrlKey || e.metaKey)) return;
    const key = e.key.toLowerCase();
    if (key === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
    else if ((key === 'z' && e.shiftKey) || key === 'y') { e.preventDefault(); redo(); }
});

// Keep button state in sync when a tool is closed by a map interaction.
for (const [panel, trigger] of [[toolPanel, toggleToolPanelBtn], [layerPanel, toggleLayersBtn]]) {
    const sync = () => {
        const open = !panel.classList.contains('hidden');
        trigger.setAttribute('aria-expanded', String(open));
        if (trigger === toggleLayersBtn) {
            trigger.lastChild.textContent = open ? 'กลับไปที่ชั้นข้อมูล' : 'แผนที่พื้นหลัง';
            trigger.querySelector('i').className = open ? 'ph ph-arrow-left' : 'ph ph-map-trifold';
        }
        if (getEl('empty-hint')) updateEmptyState();
    };
    new MutationObserver(sync).observe(panel, { attributes: true, attributeFilter: ['class'] });
}

// --- First-use guidance (shown only while the map has no pins or shapes) ---
let emptyHintDismissed = false;
const emptyHint = document.createElement('section');
emptyHint.id = 'empty-hint';
emptyHint.className = 'hidden';
emptyHint.setAttribute('aria-labelledby', 'empty-hint-title');
emptyHint.innerHTML = `
    <details>
        <summary id="empty-hint-title">
            <i class="ph ph-lightbulb" aria-hidden="true"></i>
            ปักหมุดหรือเปิดไฟล์เพื่อเริ่มงาน
            <i class="ph ph-caret-up" aria-hidden="true"></i>
        </summary>
        <div class="empty-hint-actions">
            <button type="button" id="empty-hint-quick">ปักหมุดเร็ว</button>
            <button type="button" id="empty-hint-import">นำเข้า CSV</button>
            <button type="button" id="empty-hint-open">เปิดโปรเจกต์</button>
        </div>
    </details>
    <button type="button" id="empty-hint-close" aria-label="ปิดคำแนะนำ">×</button>`;
const startOptions = emptyHint.querySelector('details');
document.body.appendChild(emptyHint);
function updateEmptyState() {
    const empty = markers.length === 0 && drawnItems.getLayers().length === 0 && !tmc.count && !tmc.placing && !planOverlay.data;
    const bar = document.getElementById('quick-pin-bar');
    const quickOn = !!bar && !bar.classList.contains('hidden');
    const toolsOpen = !getEl('file-menu').classList.contains('hidden') || !toolPanel.classList.contains('hidden') || !layerPanel.classList.contains('hidden') || !pointPanel.hidden || !getEl('survey-tools').hidden;
    const hide = !empty || emptyHintDismissed || quickOn || toolsOpen;
    if (hide) startOptions.open = false;
    emptyHint.classList.toggle('hidden', hide);
}
getEl('empty-hint-close').addEventListener('click', () => { emptyHintDismissed = true; updateEmptyState(); });
getEl('empty-hint-quick').addEventListener('click', () => { startQuickPin(); updateEmptyState(); });
getEl('empty-hint-import').addEventListener('click', () => importCsvInput.click());
getEl('empty-hint-open').addEventListener('click', () => fileInput.click());
drawnItems.on('layeradd layerremove', updateEmptyState);
quickPinDone.addEventListener('click', updateEmptyState);

// --- Dialog focus: move focus in, trap Tab inside, restore to the trigger on close ---
const DIALOG_INITIAL_FOCUS = {
    'delete-confirm-modal': '#cancel-delete-btn',
    'delete-all-confirm-modal': '#cancel-delete-all-btn'
};
const FOCUSABLE = 'button:not([disabled]), [href], input:not([type=hidden]):not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
function visibleDialogs() {
    // Only true modals trap focus; inspectors are non-modal side panels.
    return [...document.querySelectorAll('[id$="-modal"].fixed')].filter(m => !m.classList.contains('hidden'));
}
document.querySelectorAll('[id$="-modal"]').forEach(modal => {
    const isInspector = modal.classList.contains('inspector');
    modal.setAttribute('role', modal.id.includes('delete') ? 'alertdialog' : 'dialog');
    modal.setAttribute('aria-modal', isInspector ? 'false' : 'true');
    const heading = modal.querySelector('h3');
    if (heading) { heading.id = heading.id || `${modal.id}-title`; modal.setAttribute('aria-labelledby', heading.id); }
    let wasOpen = !modal.classList.contains('hidden');
    new MutationObserver(() => {
        const open = !modal.classList.contains('hidden');
        if (open === wasOpen) return;
        wasOpen = open;
        if (open) {
            if (!modal.contains(document.activeElement)) modal._returnFocus = document.activeElement;
            setTimeout(() => {
                const forced = DIALOG_INITIAL_FOCUS[modal.id] && modal.querySelector(DIALOG_INITIAL_FOCUS[modal.id]);
                if (forced) forced.focus();
                else if (!modal.contains(document.activeElement)) {
                    const first = [...modal.querySelectorAll(FOCUSABLE)].find(el => el.offsetParent !== null);
                    if (first) first.focus();
                }
            }, 0);
        } else {
            const back = modal._returnFocus;
            modal._returnFocus = null;
            if (back && document.contains(back) && back !== document.body && visibleDialogs().length === 0 && typeof back.focus === 'function') back.focus();
        }
    }).observe(modal, { attributes: true, attributeFilter: ['class'] });
});
document.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') return;
    const dialogs = visibleDialogs();
    if (!dialogs.length) return;
    const top = dialogs[dialogs.length - 1];
    const items = [...top.querySelectorAll(FOCUSABLE)].filter(el => el.offsetParent !== null);
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1];
    if (!top.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
    else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
});

// --- Inspector panels: map stays visible; show what is being edited and keep it in view ---
const INSPECTOR_IDS = ['pin-modal', 'radius-modal', 'shape-edit-modal', 'text-modal', 'rotate-modal'];
let inspectorGhost = null;
let inspectorHighlight = null;

function openInspector() {
    return INSPECTOR_IDS.map(id => getEl(id)).find(el => el && !el.classList.contains('hidden')) || null;
}

function inspectorTarget() {
    if (markerToEdit) return { latlng: markerToEdit.getLatLng(), layer: markerToEdit };
    if (textMarkerToEdit) return { latlng: textMarkerToEdit.getLatLng(), layer: textMarkerToEdit };
    if (shapeToEdit && shapeToEdit.getBounds) return { latlng: shapeToEdit.getBounds().getCenter(), layer: null };
    if (tempPinLatLng && !getEl('pin-modal').classList.contains('hidden')) return { latlng: tempPinLatLng, layer: null, isNew: true };
    return null;
}

function keepClearOfPanel(panel, latlng) {
    const content = panel.querySelector('.modal-content') || panel;
    const pr = content.getBoundingClientRect();
    const mr = map.getContainer().getBoundingClientRect();
    const pt = map.latLngToContainerPoint(latlng);
    const x = mr.left + pt.x, y = mr.top + pt.y, pad = 48;
    const narrow = window.matchMedia('(max-width: 640px)').matches;
    if (narrow) {
        if (y > pr.top - pad) map.panBy([0, y - (pr.top - pad) + (pr.top - mr.top) / 2 - pad], { animate: false });
    } else if (x < pr.right + pad && y > pr.top - pad && y < pr.bottom + pad) {
        map.panBy([-(pr.right + pad - x) - 40, 0], { animate: false });
    }
}

function syncInspector() {
    scheduleLabelLinks();
    const panel = openInspector();
    if (inspectorHighlight && inspectorHighlight._icon) inspectorHighlight._icon.classList.remove('is-editing');
    inspectorHighlight = null;
    if (inspectorGhost) { map.removeLayer(inspectorGhost); inspectorGhost = null; }
    if (!panel) return;
    const target = inspectorTarget();
    if (!target) return;
    if (target.layer && target.layer._icon) { target.layer._icon.classList.add('is-editing'); inspectorHighlight = target.layer; }
    if (target.isNew) {
        inspectorGhost = L.circleMarker(target.latlng, { radius: 14, color: '#2563eb', weight: 2, dashArray: '4 4', fillOpacity: 0.12, interactive: false }).addTo(map);
    }
    requestAnimationFrame(() => keepClearOfPanel(panel, target.latlng));
}

INSPECTOR_IDS.forEach(id => {
    const el = getEl(id);
    if (el) new MutationObserver(() => setTimeout(syncInspector, 0)).observe(el, { attributes: true, attributeFilter: ['class'] });
});

// --- Keyboard: Escape cancels the current tool, menu or dialog ---
document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || study.busy || document.querySelector('dialog[open]') || document.body.classList.contains('exporting')) return;
    if (legendSizer.hidePopover && legendSizer.matches(':popover-open')) return;
    if (!colorPickerModal.classList.contains('hidden')) return cancelColorBtn.click();
    if (!deleteConfirmModal.classList.contains('hidden')) return cancelDeleteBtn.click();
    if (!rotateModal.classList.contains('hidden')) return closeRotateModalBtn.click();
    if (!radiusModal.classList.contains('hidden') && !visibleDialogs().length) return closeRadiusModalBtn.click();
    if (!pinModal.classList.contains('hidden') && !visibleDialogs().length) {
        e.preventDefault();
        return requestPinClose();
    }
    // Escape closes one layer at a time. Keep an unfinished export frame
    // when its diagram alignment or sizing panel handles the key.
    if (!getEl('align-panel').hidden || !getEl('tmc-sizer').hidden) return;
    if (!surveySecondary.hidden) {
        setSurveyMore(false);
        surveyMore.focus();
        return;
    }
    if (startOptions.open && emptyHint.contains(document.activeElement)) {
        startOptions.open = false;
        getEl('empty-hint-title').focus();
        return;
    }
    if (!layerPanel.classList.contains('hidden')) {
        toggleLayersBtn.click();
        toggleLayersBtn.focus();
        return;
    }
    closeSurveyTools();
    if (!pointPanel.hidden) setPointPanel(false);
    closeExportPanel();
    activePin?.closePopup();
    if (deleteAllConfirmModal.classList.contains('hidden')) {
        if (fileMenu.contains(document.activeElement)) fileToggle.focus();
        if (toolPanel.contains(document.activeElement)) toggleToolPanelBtn.focus();
        closeFloatingPanels();
    }
    hideContextMenu();
    stopAllDrawing();
    hideAllModals();
    deleteAllConfirmModal.classList.add('hidden');
});

// Survey workspace
const surveyTools = getEl('survey-tools');
const surveyToggle = getEl('survey-tools-btn');
const surveyTabs = surveyTools.querySelectorAll('nav button[id^="tab-"]');
const surveyMore = getEl('survey-more'), surveySecondary = getEl('survey-secondary');
function setSurveyMore(open) {
    surveySecondary.hidden = !open;
    surveyMore.setAttribute('aria-expanded', String(open));
}
surveyMore.onclick = () => setSurveyMore(surveySecondary.hidden);
surveyMore.onkeydown = e => {
    if (e.key !== 'ArrowDown') return;
    e.preventDefault();
    setSurveyMore(true);
    (surveySecondary.querySelector('[aria-pressed=true]') || surveySecondary.querySelector('button')).focus();
};
const hiddenLayers = new Set();
let pinsLocked = false;
const overlayNames = {
    rings: 'วงรัศมี', lines: 'เส้นและลูกศร', areas: 'พื้นที่และวงกลม', text: 'ข้อความ', tmc: 'แผนภาพทางแยก TMC', plan: 'ผังซ้อน'
};
const layerNames = new Map(SURVEY_TYPE_ORDER.map(key => [key, SURVEY_TYPES[key].label]));
for (const [key, label] of Object.entries(overlayNames)) layerNames.set(key, label);

function shapeGroup(layer) {
    if (layer.isTextLabel) return 'text';
    return layer instanceof L.Polygon || layer instanceof L.Circle ? 'areas' : 'lines';
}

function syncPinLayer(marker) {
    const visible = !hiddenLayers.has(marker.pointType);
    if (visible) {
        marker.addTo(map);
        if (pinsLocked || exportLayout) marker.dragging.disable();
        else {
            marker.dragging.enable();
            // Leaflet 1.9 recreates its draggable when an icon or layer changes.
            // Keep the higher movement threshold local to pins, including after edits.
            const drag = marker.dragging._draggable;
            if (drag) drag.options.clickTolerance = 10;
        }
    } else marker.remove();
    if (visible && !hiddenLayers.has('rings')) marker.circleLayerGroup.addTo(map);
    else marker.circleLayerGroup.remove();
}

function syncSurveyLayers() {
    const counts = new Map();
    counts.set('tmc', tmc.count);
    tmc.setVisible(!hiddenLayers.has('tmc'));
    counts.set('plan', planOverlay.data ? 1 : 0);
    planOverlay.display();
    const count = (key, n = 1) => counts.set(key, (counts.get(key) || 0) + n);
    for (const marker of markers) {
        syncPinLayer(marker);
        count(marker.pointType);
        count('rings', marker.radii.length);
    }
    drawnItems.eachLayer(layer => {
        const key = shapeGroup(layer);
        count(key);
        if (hiddenLayers.has(key)) layer.removeFrom(map);
        else layer.addTo(map);
    });
    for (const key of layerNames.keys()) {
        getEl('visible-' + key).checked = !hiddenLayers.has(key);
        getEl('total-' + key).textContent = counts.get(key) || 0;
    }
    renderTraffic();
}

for (const [key, title] of layerNames) {
    const label = document.createElement('label');
    label.className = 'survey-line';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.id = 'visible-' + key;
    input.addEventListener('change', () => {
        if (input.checked) hiddenLayers.delete(key);
        else hiddenLayers.add(key);
        updateLegend();
        recordHistory();
    });
    const total = document.createElement('span');
    total.id = 'total-' + key;
    label.append(input, title, total);
    getEl('survey-layers').append(label);
}
getEl('show-all-layers').onclick = () => {
    hiddenLayers.clear();
    updateLegend();
    recordHistory();
};
getEl('lock-pins').onchange = event => {
    pinsLocked = event.target.checked;
    syncSurveyLayers();
    recordHistory();
};
getEl('move-labels').onchange = event => {
    map.getContainer().classList.toggle('moving-labels', event.target.checked);
    if (event.target.checked && !areLabelsVisible) toggleLabelsBtn.click();
};
getEl('reset-labels').onclick = () => {
    for (const marker of markers) {
        setLabelLock(marker, false);
        positionPin(marker, undefined);
        positionLabel(marker, undefined);
    }
    tmc.restore(tmc.serialize().map(d => ({ ...d, badgeOffset: d.layoutLocked ? d.badgeOffset : undefined })), tmc.links);
    recordHistory();
};

function enableLabelDrag(marker, tooltip) {
    const el = tooltip.getElement();
    if (!el) return;
    scheduleLabelLinks();
    stylePinLabel(marker, tooltip);
    if (el.onpointerdown) return;
    L.DomEvent.disableClickPropagation(el);
    el.onpointerdown = event => {
        if ((!exportLayout && !getEl('move-labels').checked) || event.button !== 0) return;
        event.preventDefault();
        const [x, y] = labelOffsetFor(marker) || [0, 0];
        const session = exportLayout;
        el.setPointerCapture(event.pointerId);
        el.onpointermove = move => {
            if (session !== exportLayout) return;
            if (move.clientX !== event.clientX || move.clientY !== event.clientY) setLabelLock(marker, true);
            positionLabel(marker, [x + move.clientX - event.clientX, y + move.clientY - event.clientY]);
        };
        el.onlostpointercapture = () => {
            el.onpointermove = null;
            recordHistory();
        };
    };
}

function closeSurveyTools() {
    if (surveyTools.hidden) return;
    setSurveyMore(false);
    if (routingActive()) leaveRouting();
    const restoreFocus = surveyTools.contains(document.activeElement);
    layerPanel.classList.add('hidden');
    surveyTools.hidden = true;
    if (restoreFocus) surveyToggle.focus();
    surveyToggle.setAttribute('aria-expanded', 'false');
    updateEmptyState();
}

function openSurveyTab(tab) {
    if (routingActive() && tab.id !== 'tab-routing') leaveRouting();
    for (const button of surveyTabs) {
        getEl(button.getAttribute('aria-controls')).hidden = button !== tab;
        button.setAttribute('aria-pressed', String(button === tab));
    }
    const secondary = surveySecondary.contains(tab);
    if (secondary && surveyTools.contains(document.activeElement)) surveyMore.focus({ preventScroll: true });
    setSurveyMore(false);
    surveyMore.classList.toggle('primary', secondary);
    surveyMore.setAttribute('aria-label', secondary ? 'เพิ่มเติม · ' + tab.textContent : 'เพิ่มเติม');
    surveyTools.scrollTop = 0;
    if (tab.id === 'tab-analysis') refreshAnalysis();
    if (tab.id === 'tab-display') syncSurveyLayers();
    if (tab.id === 'tab-flow') renderTraffic();
    if (tab.id === 'tab-routing') openRouting();
}

surveyTabs.forEach(tab => tab.onclick = () => openSurveyTab(tab));
surveyToggle.onclick = () => {
    if (!surveyTools.hidden) return closeSurveyTools();
    stopAllDrawing();
    hideContextMenu();
    closeFloatingPanels();
    surveyTools.hidden = false;
    surveyToggle.setAttribute('aria-expanded', 'true');
    const active = surveyTools.querySelector('nav [aria-pressed=true]') || surveyTabs[0];
    openSurveyTab(active);
    (surveySecondary.contains(active) ? surveyMore : active).focus();
    updateEmptyState();
};
getEl('survey-close').onclick = closeSurveyTools;
// Controls are siblings of the map. Keep file, drawing and map dialogs exclusive.
const fileMenu = getEl('file-menu'), fileToggle = getEl('file-menu-btn');
function showFiles(show) {
    fileMenu.classList.toggle('hidden', !show);
    fileToggle.setAttribute('aria-expanded', String(show));
    updateEmptyState();
}

function closeFloatingPanels() {
    startOptions.open = false;
    if (!fileMenu.classList.contains('hidden')) showFiles(false);
    if (!toolPanel.classList.contains('hidden')) toolPanel.classList.add('hidden');
    clearSearchResults();
}

controlsContainer.addEventListener('click', event => {
    const target = event.target.closest('button,input');
    if (!target || target.closest('#drawing-status')) return;
    if (!target.closest('#search-panel')) clearSearchResults();
    hideContextMenu();
    activePin?.closePopup();
    if (target !== surveyToggle) closeSurveyTools();
    if (target !== pointToggle) setPointPanel(false);
    if (target !== fileToggle && !fileMenu.contains(target)) showFiles(false);
    if (target !== toggleToolPanelBtn && !toolPanel.contains(target)) toolPanel.classList.add('hidden');
    if (target !== quickPinBtn && (quickPinActive || activeDrawHandler || isAddingText)) stopAllDrawing();
}, true);

fileToggle.addEventListener('click', () => showFiles(fileMenu.classList.contains('hidden')));
fileMenu.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (button && button !== deleteAllBtn) {
        showFiles(false);
        fileToggle.focus({ preventScroll: true });
    }
});
map.on('click contextmenu', closeFloatingPanels);
searchInput.addEventListener('input', clearSearchResults);
searchInput.addEventListener('focus', e => {
    if (getEl('search-panel').contains(e.relatedTarget)) return;
    activePin?.closePopup();
    closeFloatingPanels();
    setPointPanel(false);
    closeSurveyTools();
    stopAllDrawing();
});

map.on('contextmenu', closeSurveyTools);
drawnItems.on('layeradd', ({ layer }) => {
    // Factories mark text and arrow layers after attaching them.
    queueMicrotask(() => {
        if (drawnItems.hasLayer(layer) && hiddenLayers.has(shapeGroup(layer))) layer.removeFrom(map);
    });
});

const flowMode = getEl('flow-mode');
const flowPeriod = getEl('flow-period');
const flowSource = getEl('flow-source');
const flowError = getEl('flow-error');
const trafficOverlay = L.featureGroup().addTo(map);
const flowRouteButton = getEl('flow-route');
const flowRouteStatus = getEl('flow-route-status');
const flowRoads = new Map(); // Directed endpoint coordinates -> Valhalla LineString, shared by all periods.
const missingRoads = new Map();
const failedRoads = new Set();
let flowJob = null;
let flowProblem = '';
let flows = [];

function stopFlowRouting() {
    flowJob?.controller.abort();
    flowJob = null;
    flowProblem = '';
}

function setTraffic(rows, period, mode = 'roads') {
    stopFlowRouting();
    failedRoads.clear();
    if (!rows.length) flowRoads.clear();
    flows = rows;
    flowPeriod.replaceChildren();
    for (const value of new Set(rows.map(row => row.period))) flowPeriod.add(new Option(value, value));
    if (rows.some(row => row.period === period)) flowPeriod.value = period;
    flowMode.value = ['roads', 'circles', 'off'].includes(mode) ? mode : 'lines';
    flowSource.value = rows.length ? ['from,to,period,volume', ...rows.map(row =>
        [row.from, row.to, row.period, row.volume].map(csvCell).join(','))].join('\n') : '';
    flowError.textContent = '';
    renderTraffic();
}

function resetSurveyState() {
    legendLayout = null;
    legendSizer.hidePopover?.();
    mapLayout = layoutOptions();
    syncLayoutOptions();
    study.restore({});
    tmc.restoreColors();
    tmc.restore([]);
    clearRouting();
    hiddenLayers.clear();
    getEl('gis-summary').textContent = '';
    getEl('gis-changes').replaceChildren();
    pinsLocked = getEl('lock-pins').checked = false;
    setTraffic([]);
}

function restoreSurveyState(state) {
    if (!state) return;
    legendLayout = readLegendLayout(state.legendLayout);
    mapLayout = layoutOptions(state.layout);
    syncLayoutOptions();
    tmc.restoreColors(state.tmcColors);
    tmc.restore(state.tmc, state.links);
    restoreLayers(state);
    pinsLocked = getEl('lock-pins').checked = state.locked === true;
    study.restore(state);
    restoreTraffic(state);
}

function restoreTraffic(state) {
    flowRoads.clear();
    if (!Array.isArray(state.flows)) setTraffic([]);
    if (Array.isArray(state.flows)) {
        setTraffic(state.flows.filter(row => row && ['from', 'to', 'period'].every(k => typeof row[k] === 'string')
            && Number.isSafeInteger(row.volume) && row.volume >= 0), state.period, state.flows.length ? state.mode ?? 'lines' : 'roads');
        if (flows.length && Array.isArray(state.roads)) {
            for (const entry of state.roads) {
                if (Array.isArray(entry) && typeof entry[0] === 'string' && validRouteLine(entry[1])) {
                    flowRoads.set(entry[0], entry[1].map(([lng, lat]) => [lng, lat]));
                }
            }
        }
    }
}

function restoreLayers(state) {
    hiddenLayers.clear();
    if (Array.isArray(state.hidden)) {
        for (const key of state.hidden) if (layerNames.has(key)) hiddenLayers.add(key);
    }
}

function flowStations() {
    const stations = new Map();
    for (const marker of markers) {
        const code = marker.code.trim().toUpperCase();
        if (code) stations.set(code, stations.has(code) ? null : marker);
    }
    return stations;
}

getEl('flow-file').onchange = async event => {
    const file = event.target.files[0];
    if (!file) return;
    event.target.value = '';
    try {
        flowSource.value = await readTableText(file);
        flowError.textContent = '';
    } catch {
        flowError.textContent = 'อ่านไฟล์ไม่ได้ โปรดเลือกไฟล์ CSV อีกครั้ง';
    }
};
getEl('flow-apply').onclick = () => {
    // Tabs separate Excel cells. Commas inside those cells belong to the number.
    const text = flowSource.value;
    const first = text.trimStart().split(/\r?\n/, 1)[0];
    let rows;
    try {
        rows = parseCsv(text, first.includes('\t') ? '\t' : first.includes(';') ? ';' : ',');
    } catch (error) {
        flowError.textContent = error.message;
        return;
    }
    const header = (rows.shift() || []).map(cell => cell.trim().toLowerCase());
    const fields = ['from','to','period','volume'].map(key => header.indexOf(key));
    if (!rows.length || fields.includes(-1) || new Set(header).size !== header.length) {
        flowError.textContent = 'ใส่หัวตาราง from,to,period,volume ไม่ซ้ำกัน และข้อมูลอย่างน้อยหนึ่งแถว';
        return;
    }
    const stations = flowStations();
    const parsed = [];
    for (const row of rows) {
        const line = 'แถว ' + (parsed.length + 2) + ' ';
        if (row.length !== header.length) {
            flowError.textContent = line + 'จำนวนคอลัมน์ไม่ตรงกับหัวตาราง ถ้าใช้ CSV ให้เขียน 1200 หรือ "1,200"';
            return;
        }
        const [from, to, period, raw] = fields.map(i => row[i].trim().toUpperCase());
        if (!stations.get(from) || !stations.get(to) || from === to || !period) {
            flowError.textContent = line + 'ตรวจรหัสต้นทางและปลายทางให้ต่างกัน มีอยู่จริงและไม่ซ้ำ และระบุช่วงเวลา';
            return;
        }
        const volume = Number(raw.replaceAll(',', ''));
        if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(raw) || !Number.isSafeInteger(volume)) {
            flowError.textContent = line + 'ใส่จำนวนรถเต็มหน่วยตั้งแต่ 0 เช่น 1200 หรือ 1,200';
            return;
        }
        parsed.push({ from, to, period, volume });
    }
    setTraffic(parsed, undefined, flowMode.value);
    recordHistory();
    calculateFlowRoads();
    surveyTools.scrollTop = surveyTools.scrollHeight;
};
getEl('flow-clear').onclick = () => { setTraffic([]); recordHistory(); };
getEl('flow-fit').onclick = () => {
    const bounds = trafficOverlay.getBounds();
    if (bounds.isValid()) fitSurveyBounds(bounds);
};

function fitSurveyBounds(bounds) {
    const panel = surveyTools.getBoundingClientRect();
    const mobile = panel.width >= innerWidth - 1;
    map.fitBounds(bounds, {
        paddingTopLeft: [mobile ? 32 : panel.right + 24, 36],
        paddingBottomRight: [76, mobile ? panel.height + 18 : 46], maxZoom: 18, animate: false
    });
}

for (const input of [flowMode, flowPeriod]) input.onchange = () => {
    stopFlowRouting();
    renderTraffic();
    recordHistory();
    calculateFlowRoads();
};
flowRouteButton.onclick = () => {
    if (flowJob) {
        stopFlowRouting();
        renderTraffic();
    } else calculateFlowRoads();
};

// Only explicit table, period, mode or retry actions start network requests.
async function calculateFlowRoads() {
    if (flowJob || !missingRoads.size) return;
    const batch = [...missingRoads.keys()]
        .sort((a, b) => Number(failedRoads.has(a)) - Number(failedRoads.has(b))).slice(0, 10);
    const job = { controller: new AbortController(), batch, index: 0 };
    flowJob = job;
    flowProblem = '';
    for (const key of batch) {
        job.index++;
        updateFlowProgress();
        const { start, end } = missingRoads.get(key);
        const locations = [start, end].map(ll => ({ lat: ll.lat, lon: ll.lng }));
        try {
            const [feature] = await requestRouting(locations, 'auto', [], job.controller);
            if (flowJob !== job) return;
            // Include computed geometry in the current undo step without adding a step per request.
            const sameSnapshot = currentSnapshotMatches(projectSnapshot());
            flowRoads.set(key, feature.geometry.coordinates);
            if (sameSnapshot) historyStack[historyIndex] = projectSnapshot();
            failedRoads.delete(key);
        } catch (error) {
            if (flowJob !== job) return;
            if (error.status === 429) {
                flowProblem = 'บริการรับคำขอเต็ม กรุณาลองใหม่ภายหลัง';
                break;
            }
            if (job.controller.signal.aborted || error instanceof TypeError || error.status >= 500 || error.status === 403) {
                flowProblem = 'ติดต่อบริการไม่ได้ ตรวจเครือข่ายแล้วลองใหม่';
                break;
            }
            failedRoads.add(key);
            flowProblem = 'บางคู่หาเส้นทางไม่ได้ ลองขยับหมุดให้ใกล้ถนน';
        }
        renderTraffic();
        if (flowJob !== job) return;
    }
    flowJob = null;
    updateFlowProgress();
}

function updateFlowProgress() {
    const count = missingRoads.size;
    flowRouteButton.hidden = !count;
    flowRouteButton.textContent = flowJob ? 'หยุดคำนวณ' : 'คำนวณเส้นทางที่ขาด (' + Math.min(count, 10) + ')';
    if (flowJob && count) {
        flowRouteStatus.textContent = 'กำลังคำนวณตามถนน ' + flowJob.index + '/' + flowJob.batch.length;
    } else if (count) {
        const names = [...missingRoads.values()].map(({ from, to }) => from + ' → ' + to);
        flowRouteStatus.textContent = (flowProblem ? flowProblem + ' · ' : '') + 'ยังไม่แสดง ' + count +
            ' คู่พิกัด (' + names.join(', ') + ')';
    } else {
        flowProblem = '';
        flowRouteStatus.textContent = '';
    }
}

function trafficEdges(active) {
    const edges = new Set();
    for (const link of active) {
        const line = flowRoads.get(link.roadKey);
        if (!line) continue;
        for (let i = 1; i < line.length; i++) edges.add(line[i - 1] + '>' + line[i]);
    }
    return edges;
}

function drawRoadFlow(coords, edges, weight) {
    // Project without pixel rounding. Separate opposing flows only on shared road segments.
    const points = coords.map(([lng, lat]) => map.project([lat, lng]));
    const offsets = new Map();
    for (let i = 1; i < points.length; i++) {
        if (!edges.has(coords[i] + '>' + coords[i - 1])) continue;
        const delta = points[i].subtract(points[i - 1]);
        const length = Math.hypot(delta.x, delta.y);
        if (!length) continue;
        const left = L.point(delta.y, -delta.x).multiplyBy(6.5 / length);
        offsets.set(i - 1, offsets.has(i - 1) ? offsets.get(i - 1).add(left).divideBy(2) : left);
        offsets.set(i, left);
    }
    for (const [index, offset] of offsets) points[index] = points[index].add(offset);
    L.polyline(points.map(point => map.unproject(point)), { color: '#1558b2', opacity: 0.82, weight,
        interactive: false, smoothFactor: 0, className: 'flow-road' }).addTo(trafficOverlay);

    // Sample by distance along the rendered path, independent of how densely bends are digitized.
    const lengths = [0];
    for (let i = 1; i < points.length; i++) lengths.push(lengths[i - 1] + points[i].distanceTo(points[i - 1]));
    function sample(fraction) {
        const target = lengths.at(-1) * fraction;
        const i = lengths.findIndex(distance => distance >= target);
        if (i < 1) return { latlng: map.unproject(points[0]), angle: 0 };
        const delta = points[i].subtract(points[i - 1]);
        const t = (target - lengths[i - 1]) / (lengths[i] - lengths[i - 1]);
        return { latlng: map.unproject(points[i - 1].add(delta.multiplyBy(t))),
            angle: Math.atan2(delta.y, delta.x) * 180 / Math.PI };
    }
    const head = sample(0.56);
    const icon = arrowHeadIcon('#0b396e', head.angle);
    icon.options.className += ' flow-arrow';
    L.marker(head.latlng, { icon, interactive: false, keyboard: false, zIndexOffset: 500 }).addTo(trafficOverlay);
    const label = sample(0.28);
    const anchor = map.project(label.latlng);
    // On short links move the number to the left of travel so it cannot cover its arrow.
    if (anchor.distanceTo(map.project(head.latlng)) < 54) {
        const angle = label.angle * Math.PI / 180;
        const delta = Math.abs(Math.cos(angle)) >= Math.SQRT1_2
            ? L.point(0, -28 * Math.sign(Math.cos(angle))) : L.point(50 * Math.sign(Math.sin(angle)), 0);
        return map.unproject(anchor.add(delta));
    }
    return label.latlng;
}

function renderTraffic() {
    trafficOverlay.clearLayers();
    missingRoads.clear();
    const roads = flowMode.value === 'roads';
    getEl('flow-fit').hidden = true;
    if (!flows.length) {
        getEl('flow-summary').textContent = 'ยังไม่มีข้อมูลปริมาณรถ';
        updateFlowProgress();
        return;
    }
    const stations = flowStations();
    const links = new Map();
    const used = new Set();
    let unresolved = 0;
    const circles = flowMode.value === 'circles';
    for (const row of flows) {
        const a = stations.get(row.from), b = stations.get(row.to);
        if (!a || !b) {
            if (row.period === flowPeriod.value) unresolved++;
            continue;
        }
        if (!row.volume) continue;
        const start = a.getLatLng(), end = b.getLatLng();
        const roadKey = [start.lng, start.lat, end.lng, end.lat].join(',');
        used.add(roadKey);
        if (!map.hasLayer(a) || !map.hasLayer(b)) continue;
        const key = JSON.stringify([row.period, circles ? null : row.from, row.to]);
        if (!links.has(key)) links.set(key, { start, end, from: row.from, to: row.to, period: row.period, roadKey, volume: 0 });
        links.get(key).volume += row.volume;
    }
    for (const key of flowRoads.keys()) if (!used.has(key)) flowRoads.delete(key);
    for (const key of failedRoads) if (!used.has(key)) failedRoads.delete(key);
    const summary = getEl('flow-summary');
    const active = [...links.values()].filter(link => link.period === flowPeriod.value);
    if (roads) {
        for (const link of active) if (!flowRoads.has(link.roadKey)) missingRoads.set(link.roadKey, link);
        if (flowJob && flowJob.batch.some(key => !flowRoads.has(key) && !missingRoads.has(key))) stopFlowRouting();
    }
    updateFlowProgress();
    summary.textContent = roads
        ? 'แสดงตามถนน ' + active.filter(link => flowRoads.has(link.roadKey)).length + '/' + active.length + ' ทิศทาง'
        : active.length + (circles ? ' จุดปลายทาง' : ' ทิศทาง');
    if (unresolved) summary.textContent += ' · ข้าม ' + unresolved + ' แถวที่รหัสหายหรือซ้ำ';
    if (flowMode.value === 'off') return;
    let max = 1;
    for (const link of links.values()) max = Math.max(max, link.volume);
    // Use the same scale across periods so AM and PM remain comparable.
    const edges = roads ? trafficEdges(active) : null;
    for (const { start, end, volume, roadKey } of active) {
        let label = end;
        if (roads) {
            const coords = flowRoads.get(roadKey);
            if (!coords) continue;
            label = drawRoadFlow(coords, edges, 2 + 10 * volume / max);
        } else if (circles) {
            L.circleMarker(end, { radius: 12 + 32 * Math.sqrt(volume / max), color: '#b45309', weight: 2,
                fillColor: '#fb923c', fillOpacity: 0.42, interactive: false }).addTo(trafficOverlay);
        } else {
            const origin = map.latLngToLayerPoint(start);
            const delta = map.latLngToLayerPoint(end).subtract(origin);
            const angle = Math.atan2(delta.y, delta.x);
            const offset = L.point(-Math.sin(angle), Math.cos(angle)).multiplyBy(8);
            const at = fraction => map.layerPointToLatLng(origin.add(delta.multiplyBy(fraction)).add(offset));
            L.polyline([at(0), at(1)], { color: '#1558b2', opacity: 0.8, weight: 2 + 10 * volume / max,
                interactive: false }).addTo(trafficOverlay);
            L.marker(at(0.7), { icon: arrowHeadIcon('#0b396e', angle * 180 / Math.PI), interactive: false, keyboard: false }).addTo(trafficOverlay);
            label = at(0.4);
        }
        const text = escapeHtml(flowPeriod.value + ' · ' + volume.toLocaleString('en-US'));
        L.marker(label, { interactive: false, keyboard: false, zIndexOffset: 600,
            icon: L.divIcon({ className: roads ? 'road-tag' : 'flow-tag', iconSize: null,
                iconAnchor: roads ? [0, 0] : [16, circles ? -16 : 10],
                html: roads ? '<span class="flow-tag">' + text + '</span>' : text }) }).addTo(trafficOverlay);
    }
    getEl('flow-fit').hidden = !roads || !trafficOverlay.getLayers().length;
}
map.on('zoomend', renderTraffic);

// Survey review uses the whole project, independently of display filters.
function showAnalysisBounds(bounds) {
    closeSurveyTools();
    map.fitBounds(bounds, { maxZoom: 18, padding: [48, 48], animate: false });
}

function analysisResult(container, text, bounds) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = text;
    button.addEventListener('click', () => showAnalysisBounds(bounds));
    container.append(button);
}

function checkSurveyPoints() {
    const distance = getEl('qa-distance');
    const summary = getEl('qa-summary');
    const results = getEl('qa-results');
    results.replaceChildren();
    if (!distance.value || !distance.validity.valid) {
        summary.textContent = 'กรอกระยะ 0 ถึง 10,000 เมตร';
        return;
    }
    const limit = distance.valueAsNumber;
    const groups = new Map();
    const issues = new Map();
    function flag(marker, reason) {
        if (!issues.has(marker)) issues.set(marker, []);
        issues.get(marker).push(reason);
    }
    for (const marker of markers) {
        const code = marker.code.trim().toUpperCase();
        if (!code) {
            if (marker.pointType !== 'general') flag(marker, 'ขาดรหัส');
            continue;
        }
        if (!groups.has(code)) groups.set(code, []);
        groups.get(code).push(marker);
    }
    for (const group of groups.values()) {
        if (group.length > 1) group.forEach(m => flag(m, 'รหัสซ้ำ'));
    }

    // Only compare points within the latitude band. Report one nearest neighbour per pin.
    const sorted = markers.slice().sort((a, b) => a.getLatLng().lat - b.getLatLng().lat);
    const nearest = new Map();
    function consider(marker, other, meters) {
        if (!nearest.has(marker) || nearest.get(marker).meters > meters) {
            nearest.set(marker, { other, meters });
        }
    }
    for (let i = 0; i < sorted.length; i++) {
        const a = sorted[i];
        for (let j = i + 1; j < sorted.length; j++) {
            const b = sorted[j];
            if (b.getLatLng().lat - a.getLatLng().lat > limit / 110000) break;
            const meters = a.getLatLng().distanceTo(b.getLatLng());
            if (meters <= limit) {
                consider(a, b, meters);
                consider(b, a, meters);
            }
        }
    }
    const names = new Map(markers.map((m, i) => [m, displayName(m) || 'หมุด ' + (i + 1)]));
    for (const [marker, { other, meters }] of nearest) {
        flag(marker, 'ห่างจาก ' + names.get(other) + ' ' + meters.toFixed(1) + ' ม.');
    }
    summary.textContent = markers.length ? 'ควรตรวจ ' + issues.size + ' จาก ' + markers.length + ' จุด' : 'ยังไม่มีจุดสำรวจ';
    for (const [marker, reasons] of issues) {
        const bounds = L.latLngBounds([marker.getLatLng()]);
        if (nearest.has(marker)) bounds.extend(nearest.get(marker).other.getLatLng());
        analysisResult(results, names.get(marker) + ' · ' + reasons.join(' · '), bounds);
    }
}

// Include points on an edge, and use even–odd parity for interior holes.
function insideSurveyPolygon(point, rings) {
    let inside = false;
    for (const ring of rings) {
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
            const a = ring[j], b = ring[i];
            if (L.LineUtil.pointToSegmentDistance(point, a, b) < 0.000001) return true;
            if ((a.y > point.y) === (b.y > point.y)) continue;
            const crossing = a.x + (point.y - a.y) * (b.x - a.x) / (b.y - a.y);
            if (point.x < crossing) inside = !inside;
        }
    }
    return inside;
}

function countSurveyAreas() {
    const results = getEl('area-counts');
    results.replaceChildren();
    const points = markers.map(marker => ({
        location: marker.getLatLng(),
        projected: map.options.crs.project(marker.getLatLng()),
        type: marker.pointType
    }));
    drawnItems.eachLayer(area => {
        if (!(area instanceof L.Circle || area instanceof L.Polygon)) return;
        let contains;
        if (area instanceof L.Circle) {
            contains = point => area.getLatLng().distanceTo(point.location) <= area.getRadius();
        } else {
            const rings = area.getLatLngs();
            if (!rings.length || !rings[0].length) return;
            const polygons = rings[0][0] instanceof L.LatLng ? [rings] : rings;
            const projected = polygons.map(polygon => polygon.map(ring => ring.map(ll => map.options.crs.project(ll))));
            contains = point => projected.some(polygon => insideSurveyPolygon(point.projected, polygon));
        }
        const counts = new Map();
        let total = 0;
        for (const point of points) {
            if (!contains(point)) continue;
            total++;
            counts.set(point.type, (counts.get(point.type) || 0) + 1);
        }
        const details = [...counts].map(([type, count]) => SURVEY_TYPES[type].label + ' ' + count);
        const areaName = routingCaption(area) || shapeKindLabel(area) + ' ' + (results.childElementCount + 1);
        const title = areaName + ' · ' + total + ' จุด';
        analysisResult(results, [title, ...details].join(' · '), area.getBounds());
    });
    if (!results.childElementCount) results.textContent = 'วาดวงกลม สี่เหลี่ยม หรือรูปหลายเหลี่ยมบนแผนที่เพื่อนับจุด';
}

function refreshAnalysis() {
    checkSurveyPoints();
    countSurveyAreas();
}
getEl('qa-check').addEventListener('click', refreshAnalysis);
getEl('qa-distance').addEventListener('change', checkSurveyPoints);

// Convert only within WGS84 UTM zones 47N and 48N. Proj4 expects longitude first.
const coordInput = getEl('coord-input');
const coordMode = getEl('coord-mode');
const coordOutput = getEl('coord-output');
const coordShow = getEl('coord-show');
function resetCoordinateResult() {
    coordOutput.textContent = '';
    coordShow.hidden = true;
    coordShow.onclick = null;
}
function changeCoordinateMode() {
    resetCoordinateResult();
    const geographic = coordMode.value === 'll';
    coordInput.value = '';
    coordInput.placeholder = geographic ? '13.7563, 100.5018' : '500000, 1500000';
    getEl('coord-label').textContent = geographic ? 'ละติจูด, ลองจิจูด' : 'Easting, Northing (เมตร)';
}
async function convertSurveyCoordinate() {
    resetCoordinateResult();
    const action = getEl('coord-convert');
    action.disabled = true;
    coordOutput.textContent = 'กำลังแปลงพิกัด…';
    try {
        if (!window.proj4) await loadScript('https://cdn.jsdelivr.net/npm/proj4@2.15.0/dist/proj4.js');
        const geographic = coordMode.value === 'll';
        const ll = parseLatLng(coordInput.value);
        const pair = coordInput.value.trim().split(/\s*,\s*|\s+/);
        const zone = geographic ? (ll && ll.lng < 102 ? 47 : 48) : Number(coordMode.value);
        if (geographic ? !ll : pair.length !== 2 || !pair.every(v => /^\d+(\.\d+)?$/.test(v))) {
            coordOutput.textContent = 'ตรวจรูปแบบพิกัด เช่น ' + coordInput.placeholder;
            return;
        }
        const projection = '+proj=utm +zone=' + zone + ' +datum=WGS84 +units=m +no_defs';
        const [lng, lat] = geographic ? [ll.lng, ll.lat] : window.proj4(projection, 'EPSG:4326', pair.map(Number));
        const west = zone === 47 ? 96 : 102;
        if (!(lat >= 0 && lat <= 84 && lng >= west - 0.000001 && lng <= west + 6.000001)) {
            coordOutput.textContent = 'พิกัดอยู่นอกโซนที่รองรับ โปรดตรวจโซน 47N หรือ 48N';
            return;
        }
        if (geographic) {
            const [east, north] = window.proj4('EPSG:4326', projection, [lng, lat]);
            coordOutput.textContent = 'UTM ' + zone + 'N · ' + east.toFixed(2) + ', ' + north.toFixed(2) + ' ม.';
        } else {
            coordOutput.textContent = lat.toFixed(7) + ', ' + lng.toFixed(7);
        }
        coordShow.hidden = false;
        coordShow.onclick = () => showAnalysisBounds(L.latLngBounds([[lat, lng]]));
    } catch (error) {
        coordOutput.textContent = 'แปลงพิกัดไม่ได้ ตรวจข้อมูลและการเชื่อมต่อแล้วลองอีกครั้ง';
    } finally {
        action.disabled = false;
    }
}
coordMode.addEventListener('change', changeCoordinateMode);
coordInput.addEventListener('input', resetCoordinateResult);
getEl('coord-convert').addEventListener('click', convertSurveyCoordinate);
getEl('coord-center').addEventListener('click', () => {
    coordMode.value = 'll';
    changeCoordinateMode();
    const center = map.getCenter();
    coordInput.value = center.lat.toFixed(7) + ', ' + center.lng.toFixed(7);
    convertSurveyCoordinate();
});

// --- GIS interchange and read-only comparison against a project file ---
(() => {
    const status = getEl('gis-status');
    const summary = getEl('gis-summary');
    const changes = getEl('gis-changes');
    const position = ll => [ll.lng, ll.lat];
    const validPosition = xy => Array.isArray(xy) && Number.isFinite(xy[0]) && Number.isFinite(xy[1])
        && Math.abs(xy[0]) <= 180 && Math.abs(xy[1]) <= 90;

    function exportGeoJSON() {
        const project = serializeProject();
        const features = [];
        function add(type, coordinates, properties) {
            features.push({ type: 'Feature', geometry: { type, coordinates }, properties });
        }
        for (const m of project.markers) {
            add('Point', position(m.latlng), {
                code: m.code, name: m.labelText, pointType: m.pointType, color: m.markerColor, radii: m.radii,
                labelOffset: m.labelOffset, pinOffset: m.pinOffset, ...(m.labelLocked && { labelLocked: true })
            });
        }
        for (const shape of project.shapes) {
            const { kind, color, fillColor } = shape;
            if (kind === 'geojson') {
                features.push({ ...shape.feature, properties: { ...shape.feature.properties, ...shape.style } });
            } else if (kind === 'arrow') {
                add('LineString', shape.latlngs.map(position), { mapTools: kind, color });
            } else if (kind === 'text') {
                add('Point', position(shape.latlng), { mapTools: kind, name: shape.text, rotation: shape.rotation });
            } else if (kind === 'circle') {
                const ring = circleRing(shape.center, shape.radius).split(' ').map(pair => pair.split(',').slice(0, 2).map(Number));
                ring[ring.length - 1] = ring[0];
                add('Polygon', [ring.reverse()], { mapTools: kind, center: position(shape.center), radius: shape.radius, color, fillColor });
            }
        }
        if (!features.length) {
            status.textContent = 'ยังไม่มีข้อมูลให้ส่งออก';
            return;
        }
        const blob = new Blob([JSON.stringify({ type: 'FeatureCollection', features })], { type: 'application/geo+json' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = projectFileName().replace('.json', '.geojson');
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
        status.textContent = `ส่งออก ${features.length} รายการ`;
    }

    // Leaflet.draw edits one simple geometry per layer. Split multi geometries before loading.
    function* simpleFeatures(item, properties = {}) {
        if (item?.type === 'FeatureCollection' && Array.isArray(item.features)) {
            for (const feature of item.features) yield* simpleFeatures(feature);
        } else if (item?.type === 'Feature') {
            yield* simpleFeatures(item.geometry, item.properties || {});
        } else if (item?.type === 'GeometryCollection' && Array.isArray(item.geometries)) {
            for (const geometry of item.geometries) yield* simpleFeatures(geometry, properties);
        } else if (['MultiPoint', 'MultiLineString', 'MultiPolygon'].includes(item?.type) && Array.isArray(item.coordinates)) {
            for (const coordinates of item.coordinates) yield* simpleFeatures({ type: item.type.slice(5), coordinates }, properties);
        } else {
            const { type, coordinates } = item || {};
            const line = xy => Array.isArray(xy) && xy.length >= 2 && xy.every(validPosition);
            const ring = xy => line(xy) && xy.length >= 4 && xy[0][0] === xy.at(-1)[0] && xy[0][1] === xy.at(-1)[1];
            const valid = (type === 'Point' && validPosition(coordinates))
                || (type === 'LineString' && line(coordinates))
                || (type === 'Polygon' && Array.isArray(coordinates) && coordinates.length && coordinates.every(ring));
            if (!valid) throw new Error('invalid geometry');
            yield { type: 'Feature', properties, geometry: { type, coordinates } };
        }
    }

    async function appendGeoJSON(data) {
        const pins = [], shapes = [];
        const bounds = L.latLngBounds([]);
        const reserved = new Set(markers.map(m => m.code.trim().toUpperCase()));
        for (const feature of simpleFeatures(data)) {
            const { properties: p, geometry: { type, coordinates } } = feature;
            const color = safeColor(p.color || p.stroke);
            const fillColor = safeColor(p.fillColor || p.fill, color);
            if (type === 'Point') {
                const latlng = L.GeoJSON.coordsToLatLng(coordinates);
                const labelText = String(p.name ?? p.labelText ?? p['ชื่อ'] ?? '');
                if (p.mapTools === 'text') {
                    bounds.extend(latlng);
                    shapes.push({ kind: 'text', latlng, text: labelText, rotation: Number(p.rotation) || 0 });
                } else {
                    const code = String(p.code ?? p['รหัส'] ?? '').trim();
                    const pointType = typeFromCsv(p.pointType || p.type, code);
                    const key = code.toUpperCase();
                    const duplicate = !!key && reserved.has(key);
                    reserved.add(key);
                    const radii = Array.isArray(p.radii) ? p.radii.filter(r => Number.isFinite(r?.distance) && r.distance > 0)
                        .map((r, id) => ({ id: id + 1, distance: r.distance, color: safeColor(r.color) })) : [];
                    pins.push({ code, pointType, duplicate, latlng, labelText: labelText || (pointType === 'general' ? code : ''),
                        markerColor: SURVEY_TYPES[pointType].color || color, radii, labelOffset: p.labelOffset, pinOffset: p.pinOffset, labelLocked: p.labelLocked });
                }
            } else if (type === 'LineString' && p.mapTools === 'arrow') {
                shapes.push({ kind: 'arrow', latlngs: L.GeoJSON.coordsToLatLngs(coordinates), color });
            } else if (type === 'Polygon' && p.mapTools === 'circle' && validPosition(p.center) && Number.isFinite(p.radius) && p.radius > 0) {
                shapes.push({ kind: 'circle', center: L.GeoJSON.coordsToLatLng(p.center), radius: p.radius, color, fillColor });
            } else {
                shapes.push({ kind: 'geojson', feature, style: { color, fillColor } });
            }
            if (type !== 'Point') bounds.extend(L.geoJSON(feature).getBounds());
        }
        const duplicates = pins.filter(pin => pin.duplicate);
        const choice = duplicates.length ? await confirmDuplicateCodes(duplicates) : 'all';
        if (choice === 'cancel') return;
        const selected = pins.filter(pin => choice === 'all' || !pin.duplicate);
        if (!selected.length && !shapes.length) {
            status.textContent = 'ไม่มีรายการใหม่ให้นำเข้า';
            return;
        }
        const previous = serializeProject();
        recordHistory();
        try {
            for (const pin of selected) {
                if (!pin.code) pin.code = nextCode(SURVEY_TYPES[pin.pointType].prefix, null, reserved);
                createMarkerFromData(pin);
                bounds.extend(pin.latlng);
            }
            const count = drawnItems.getLayers().length;
            loadShapesV2(shapes);
            if (drawnItems.getLayers().length !== count + shapes.length) throw new Error('incomplete import');
            updateLegend();
            map.fitBounds(bounds, { padding: [50, 50], maxZoom: 17 });
            recordHistory();
        } catch (error) {
            loadProject(previous, { fitView: true });
            throw error;
        }
        summary.textContent = '';
        changes.replaceChildren();
        status.textContent = `นำเข้า ${selected.length} หมุด และรูปทรงหรือข้อความ ${shapes.length} รายการ`;
        closeSurveyTools();
        showToast(status.textContent);
    }

    function compareProject(data, filename) {
        if (!Array.isArray(data?.markers)) throw new Error('invalid project');
        let skipped = 0;
        const duplicate = new Set();
        function indexByCode(points) {
            const index = new Map();
            for (const point of points) {
                const code = String(point.code ?? '').trim().toUpperCase();
                if (!code) { skipped++; continue; }
                const ll = L.latLng(point.latlng);
                if (!ll || !validPosition(position(ll))) throw new Error('invalid position');
                if (index.has(code)) duplicate.add(code);
                index.set(code, ll);
            }
            return index;
        }
        const before = indexByCode(data.markers);
        const now = indexByCode(serializeProject().markers);
        let added = 0, removed = 0, moved = 0;
        for (const code of new Set([...now.keys(), ...before.keys()])) {
            if (duplicate.has(code)) continue;
            const old = before.get(code), current = now.get(code);
            let label;
            if (!old) { label = 'เพิ่ม'; added++; }
            else if (!current) { label = 'ลบ'; removed++; }
            else {
                const distance = old.distanceTo(current);
                if (distance < 1) continue;
                label = `ย้าย ${distance.toFixed(1)} ม.`;
                moved++;
            }
            const button = document.createElement('button');
            button.type = 'button';
            button.textContent = `${code} · ${label}`;
            button.addEventListener('click', () => {
                closeSurveyTools();
                map.setView(current || old, Math.max(map.getZoom(), 17));
                if (!current) showToast(`ตำแหน่งเดิมของ ${code}`);
            });
            changes.append(button);
        }
        summary.textContent = `เทียบกับ ${filename} ณ เวลาที่เลือกไฟล์ · เพิ่ม ${added} ลบ ${removed} ย้าย ${moved} จุด`
            + (skipped ? ` · ข้าม ${skipped} รายการที่ไม่มีรหัส` : '')
            + (duplicate.size ? ` · ข้ามรหัสซ้ำ ${[...duplicate].join(', ')}` : '');
    }

    function bindFile(button, input, action, feedback, message) {
        getEl(button).addEventListener('click', () => getEl(input).click());
        getEl(input).addEventListener('change', async event => {
            const file = event.target.files[0];
            if (!file) return;
            event.target.value = '';
            feedback.textContent = '';
            if (action === compareProject) changes.replaceChildren();
            getEl(button).disabled = true;
            try {
                await action(JSON.parse(await file.text()), file.name);
            } catch (error) {
                feedback.textContent = message;
            } finally {
                getEl(button).disabled = false;
            }
        });
    }
    getEl('gis-export-btn').addEventListener('click', exportGeoJSON);
    bindFile('gis-import-btn', 'gis-input', appendGeoJSON, status, 'นำเข้าไม่ได้ ตรวจชนิดรูปทรงและพิกัด WGS84 ในไฟล์ GeoJSON');
    bindFile('gis-compare-btn', 'gis-baseline', compareProject, summary, 'เลือกไฟล์โปรเจกต์ Map Tools ที่มีรายการหมุดและพิกัดถูกต้อง');
})();
// Road routing and travel-time contours. Only accepted results become project shapes.
const routePanel = getEl('survey-routing');
const routeMode = getEl('route-mode');
const routeStatus = getEl('route-status');
const routeRun = getEl('route-run');
const routeSave = getEl('route-save');
const routePins = getEl('route-pin');
const routeTimes = getEl('route-times');
const routeStops = [];
const stopMarkers = L.layerGroup().addTo(map);
const routePreview = L.featureGroup().addTo(map);
const travelModes = { auto: 'รถยนต์', pedestrian: 'เดิน', bicycle: 'จักรยาน' };
let areaMode = false;
let routeRequest = null;
let nextRouteTime = 0;

function routingActive() {
    return !surveyTools.hidden && !routePanel.hidden;
}

function routingCaption(layer) {
    const data = layer.feature?.properties?.mapToolsRoute;
    if (!data || !Object.hasOwn(travelModes, data.mode)) return '';
    const mode = travelModes[data.mode];
    if (layer instanceof L.Polygon && Number.isFinite(data.minutes)) return mode + ' · ' + data.minutes + ' นาที';
    if (!Number.isFinite(data.meters) || !Number.isFinite(data.seconds)) return '';
    const distance = data.meters < 1000 ? Math.round(data.meters) + ' ม.' : (data.meters / 1000).toFixed(2) + ' กม.';
    return mode + ' · ' + distance + ' · ประมาณ ' + Math.max(1, Math.round(data.seconds / 60)) + ' นาที';
}

function decorateRoutingLayer(layer) {
    const text = routingCaption(layer);
    if (!text) return;
    const area = layer instanceof L.Polygon;
    layer.setStyle(area ? { weight: 2, fillOpacity: 0.14 } : { weight: 5 });
    layer.bindTooltip(text, { sticky: true, className: 'route-caption' });
}

function discardRoutePreview() {
    routeRequest?.abort();
    routeRequest = null;
    routePreview.clearLayers();
    routeSave.hidden = true;
    routeRun.disabled = false;
    routeStatus.textContent = '';
}

function leaveRouting() {
    discardRoutePreview();
    stopMarkers.clearLayers();
    map.getContainer().classList.remove('picking-route');
}

function clearRouting() {
    routeStops.length = 0;
    getEl('route-coord').value = '';
    refreshStops();
}

function openRouting() {
    map.getContainer().classList.add('picking-route');
    routePins.replaceChildren(new Option('เลือกจากหมุดในโปรเจกต์…', ''));
    for (const [i, marker] of markers.entries()) {
        routePins.add(new Option(displayName(marker) || 'หมุด ' + (i + 1), String(L.stamp(marker))));
    }
    routePins.hidden = !markers.length;
    refreshStops();
}

function refreshStops() {
    discardRoutePreview();
    stopMarkers.clearLayers();
    const list = getEl('route-stops');
    list.replaceChildren();
    routeStops.forEach(({ latlng, name }, index) => {
        const row = document.createElement('li');
        const remove = document.createElement('button');
        remove.textContent = '×';
        remove.setAttribute('aria-label', 'ลบจุดที่ ' + (index + 1));
        remove.onclick = () => {
            routeStops.splice(index, 1);
            refreshStops();
        };
        row.append((index + 1) + '. ' + (name || latlng.lat.toFixed(5) + ', ' + latlng.lng.toFixed(5)), remove);
        list.append(row);
        if (!routingActive()) return;
        const pin = L.marker(latlng, {
            draggable: true, zIndexOffset: 1000, title: 'ลากเพื่อย้ายจุดที่ ' + (index + 1),
            icon: L.divIcon({ className: 'route-stop', html: String(index + 1), iconSize: [28, 28] })
        }).addTo(stopMarkers);
        pin.on('dragstart', discardRoutePreview);
        pin.on('dragend', () => {
            routeStops[index] = { latlng: pin.getLatLng() };
            refreshStops();
        });
    });
    getEl('route-reverse').disabled = routeStops.length < 2;
}

function appendStop(latlng, name = '') {
    if (areaMode) routeStops.length = 0;
    if (routeStops.length >= 10) {
        routeStatus.textContent = 'เลือกได้สูงสุด 10 จุด ลบหรือลากจุดเดิมเพื่อแก้ไข';
        return;
    }
    routeStops.push({ latlng, name });
    refreshStops();
}

map.on('click', event => {
    if (routingActive()) appendStop(event.latlng);
});
routePins.onchange = () => {
    const marker = markers.find(m => L.stamp(m) === Number(routePins.value));
    if (marker) appendStop(marker.getLatLng(), displayName(marker));
    routePins.value = '';
};
getEl('route-add').onclick = () => {
    const input = getEl('route-coord');
    const ll = parseLatLng(input.value);
    if (!ll) {
        routeStatus.textContent = 'ตรวจพิกัด เช่น 13.7466, 100.5293';
        return;
    }
    appendStop(ll);
    input.value = '';
};
getEl('route-reset').onclick = clearRouting;
getEl('route-reverse').onclick = () => { routeStops.reverse(); refreshStops(); };
routeMode.onchange = discardRoutePreview;
routeTimes.oninput = discardRoutePreview;
function chooseRoutingMode(area) {
    if (areaMode === area) return;
    areaMode = area;
    routeStops.splice(1);
    getEl('route-line').setAttribute('aria-pressed', String(!area));
    getEl('route-area').setAttribute('aria-pressed', String(area));
    getEl('route-times-label').hidden = !area;
    getEl('route-reverse').hidden = area;
    routeRun.textContent = area ? 'คำนวณพื้นที่' : 'คำนวณเส้นทาง';
    refreshStops();
}
getEl('route-line').onclick = () => chooseRoutingMode(false);
getEl('route-area').onclick = () => chooseRoutingMode(true);

function validRoutePoint(p) {
    return Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1])
        && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90;
}

function validRouteLine(coords) {
    return Array.isArray(coords) && coords.length >= 2 && coords.every(validRoutePoint) &&
        coords.some(p => p[0] !== coords[0][0] || p[1] !== coords[0][1]);
}

function routingFeatures(data, mode, times) {
    const features = [];
    function add(type, coordinates, metrics, color) {
        const properties = { mapToolsRoute: { mode, ...metrics }, color };
        features.push({ type: 'Feature', geometry: { type, coordinates }, properties });
    }
    if (!times.length) {
        const route = data.routes?.[0];
        const line = route?.geometry;
        if (line?.type !== 'LineString' || !validRouteLine(line.coordinates) ||
            !Number.isFinite(route.distance) || route.distance <= 0 ||
            !Number.isFinite(route.duration) || route.duration < 0) throw new Error('route');
        add('LineString', line.coordinates, { meters: route.distance, seconds: route.duration }, '#1757b9');
    } else {
        const colors = ['#00805f', '#2260ce', '#9333bf', '#c2410c'];
        for (const minutes of times.slice().reverse()) {
            const matches = data.features.filter(f => Number(f.properties.contour) === minutes);
            if (!matches.length) throw new Error('missing contour');
            for (const { geometry } of matches) {
                const polygons = geometry.type === 'Polygon' ? [geometry.coordinates]
                    : geometry.type === 'MultiPolygon' ? geometry.coordinates : [];
                if (!polygons.length) throw new Error('polygon');
                for (const rings of polygons) {
                    if (!rings.length || !rings.every(r => r.length >= 4 && r.every(validRoutePoint) &&
                        r[0][0] === r.at(-1)[0] && r[0][1] === r.at(-1)[1])) throw new Error('ring');
                    add('Polygon', rings, { minutes }, colors[times.indexOf(minutes)]);
                }
            }
        }
    }
    return features;
}

// Both survey tools share one limit on requests to the public Valhalla service.
async function requestRouting(locations, mode, times, controller) {
    while (Date.now() < nextRouteTime) {
        await new Promise(resolve => setTimeout(resolve, nextRouteTime - Date.now()));
        if (controller.signal.aborted) throw new Error('cancelled');
    }
    const params = times.length ? { polygons: true, contours: times.map(time => ({ time })) }
        : { format: 'osrm', shape_format: 'geojson', directions_type: 'none' };
    const url = new URL('https://valhalla1.openstreetmap.de/' + (times.length ? 'isochrone' : 'route'));
    url.searchParams.set('json', JSON.stringify({ locations, costing: mode, ...params }));
    nextRouteTime = Date.now() + 1000;
    const timeout = setTimeout(() => controller.abort(), 25000);
    try {
        const response = await fetch(url, { signal: controller.signal, headers: { 'X-Client-Id': 'bokoboss.github.io/map-tools' } });
        if (!response.ok) {
            const error = new Error('Valhalla');
            error.status = response.status;
            throw error;
        }
        return routingFeatures(await response.json(), mode, times);
    } finally {
        clearTimeout(timeout);
    }
}

routeRun.onclick = async () => {
    if (routeRequest) return;
    if (routeStops.length < (areaMode ? 1 : 2)) {
        routeStatus.textContent = areaMode ? 'เลือกจุดเริ่มต้นบนแผนที่' : 'เลือกต้นทางและปลายทางอย่างน้อย 2 จุด';
        return;
    }
    const times = areaMode ? routeTimes.value.trim().split(/\s*,\s*|\s+/).map(Number).sort((a,b) => a-b) : [];
    if (times.length > 4 || new Set(times).size !== times.length ||
        times.some(n => !Number.isInteger(n) || n < 1 || n > 60)) {
        routeStatus.textContent = 'ใช้เวลา 1–60 นาที ไม่ซ้ำกัน สูงสุด 4 ค่า เช่น 5, 10, 15';
        return;
    }
    if (Date.now() < nextRouteTime) {
        routeStatus.textContent = 'กรุณารอสักครู่ก่อนคำนวณอีกครั้ง';
        return;
    }
    discardRoutePreview();
    const locations = routeStops.map(({ latlng }) => ({ lat: latlng.lat, lon: latlng.lng }));
    const mode = routeMode.value;
    const controller = new AbortController();
    routeRequest = controller;
    routeRun.disabled = true;
    routeStatus.textContent = 'กำลังคำนวณตามโครงข่ายถนน…';
    try {
        const features = await requestRouting(locations, mode, times, controller);
        if (routeRequest !== controller) return;
        const layers = L.geoJSON(features, { style: f => ({ color: f.properties.color }), onEachFeature: (_, layer) => decorateRoutingLayer(layer) });
        layers.eachLayer(layer => routePreview.addLayer(layer));
        const first = routePreview.getLayers()[0];
        routeStatus.textContent = areaMode ? 'พื้นที่สะสมจากจุดเริ่มต้น' : routingCaption(first);
        if (areaMode) {
            for (const time of times) {
                const feature = features.find(f => f.properties.mapToolsRoute.minutes === time);
                const swatch = L.DomUtil.create('span', 'contour-color', routeStatus);
                swatch.style.background = feature.properties.color;
                routeStatus.append(time + ' นาที ');
            }
        }
        routeSave.hidden = false;
        surveyTools.scrollTop = surveyTools.scrollHeight;
        const bounds = routePreview.getBounds();
        routeStops.forEach(stop => bounds.extend(stop.latlng));
        fitSurveyBounds(bounds);
    } catch (error) {
        if (routeRequest !== controller) return;
        routePreview.clearLayers();
        routeSave.hidden = true;
        routeStatus.textContent = error.status === 429 ? 'บริการรับคำขอเต็ม กรุณาลองใหม่ภายหลัง'
            : error.status ? 'คำนวณไม่ได้ (' + error.status + ') ลองขยับจุดให้ใกล้ถนนหรือเปลี่ยนวิธีเดินทาง'
            : controller.signal.aborted ? 'หมดเวลารอ กรุณาลองใหม่'
            : 'คำนวณไม่ได้ ตรวจเครือข่ายและตำแหน่งใกล้ถนน แล้วลองอีกครั้ง';
    } finally {
        if (routeRequest === controller) {
            routeRequest = null;
            routeRun.disabled = false;
        }
    }
};
routeSave.onclick = () => {
    const layers = routePreview.getLayers();
    if (!layers.length) return;
    const resultBounds = routePreview.getBounds();
    recordHistory();
    routePreview.clearLayers();
    for (const layer of layers) {
        hiddenLayers.delete(shapeGroup(layer));
        layer.unbindTooltip();
        addShapeLayer(layer);
    }
    updateLegend();
    recordHistory();
    closeSurveyTools();
    map.fitBounds(resultBounds, { padding: [52, 52], maxZoom: 18, animate: false });
    showToast(areaMode ? 'เพิ่มพื้นที่ตามเวลาแล้ว' : routingCaption(layers[0]));
};

// Turning movement counts. A draft never changes the saved layers until submitted.
const tmc = (() => {
    const directions = ['เหนือ', 'ตะวันออก', 'ใต้', 'ตะวันตก'];
    const turns = ['เลี้ยวซ้าย', 'ตรง', 'เลี้ยวขวา', 'กลับรถ'];
    const periods = { am: 'เช้า', pm: 'เย็น', both: 'เช้า (เย็น)' };
    const extras = { none: '', project: 'รถโครงการ', construction: 'รถก่อสร้าง' };
    const navy = '#132f48';
    const inColor = getEl('tmc-in-color'), outColor = getEl('tmc-out-color');
    const defaultsSelected = () => inColor.value === inColor.defaultValue && outColor.value === outColor.defaultValue;
    const resetColors = getEl('tmc-colors-reset');
    const [sampleIn, sampleOut] = getEl('tmc-color-sample').querySelectorAll('b');

    // A single palette covers all junctions and scenarios in the project.
    function showColors() {
        sampleIn.style.color = inColor.value;
        sampleOut.style.color = outColor.value;
        resetColors.disabled = defaultsSelected();
    }
    function restoreColors(colors) {
        for (const [control, value] of [[inColor, colors?.in], [outColor, colors?.out]]) {
            control.value = typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value : control.defaultValue;
        }
        showColors();
    }
    function applyColors() {
        showColors();
        for (const { data, bubble } of records.values()) bubble.setIcon(bubbleIcon(data));
        updateLegend();
        recordHistory();
        autosaveNow();
    }
    for (const control of [inColor, outColor]) {
        control.oninput = showColors;
        control.onchange = applyColors;
    }
    resetColors.onclick = () => {
        restoreColors();
        applyColors();
    };
    restoreColors();
    const editor = getEl('tmc-editor'), form = getEl('tmc-form');
    const layers = L.layerGroup();
    const records = new Map();
    const fields = ['name', 'style', 'size', 'angle', 'period', 'extra'];
    const codes = ['N', 'E', 'S', 'W', 'A', 'B'];
    const bearings = {
        standard: [0, 90, 180, 270], y: [0, 120, null, 240], skew: [0, 65, 180, 245],
        five: [0, 72, 144, 288, 216], six: [0, 60, 180, 300, 120, 240],
        round: [0, 90, 180, 270], uturn: [0, null, 180], segment: [0, null, 180]
    };
    const laneTypes = { L: '←', S: '↑', R: '→', U: '↶', LS: '←↑', SR: '↑→', LR: '←→', LSR: '←↑→', RU: '→↶' };
    const arms = d => bearings[d.geometry].flatMap((a, i) => a == null || i === d.missing ? [] : [i]);
    const twoWay = geometry => geometry === 'uturn' || geometry === 'segment';
    const angleLimit = geometry => twoWay(geometry) ? 180 : 45;
    const bearing = (d, i) => (d.geometry === 'segment' ? null : d.angles[i]) ?? bearings[d.geometry][i];
    const headingOf = (d, i) => (bearing(d, i) + d.angle + 360) % 360;
    const turnDelta = (d, from, to) => (bearing(d, to) - bearing(d, from) + 360) % 360;
    const radial = d => d.geometry !== 'standard' || arms(d).some(i => bearing(d, i) !== i * 90);
    const compass = ['เหนือ', 'ตอ.เฉียงเหนือ', 'ตะวันออก', 'ตอ.เฉียงใต้', 'ใต้', 'ตต.เฉียงใต้', 'ตะวันตก', 'ตต.เฉียงเหนือ'];
    function armName(d, i) {
        if (!radial(d)) return directions[i];
        const angle = headingOf(d, i);
        return compass[Math.round(angle / 45) % 8] + (angle % 90 ? ' ' + angle + '°' : '');
    }
    // Preserve the original 4 x 4 left / through / right / U-turn array verbatim.
    // Extra destinations A and B follow it, then all movements from A and B.
    function slot(from, to) {
        if (from >= 4) return 24 + (from - 4) * 6 + to;
        if (to >= 4) return 16 + from * 2 + to - 4;
        return from * 4 + (to - from + 3) % 4;
    }
    // A road segment has exactly two through movements. Keep any hidden
    // volumes in the project so switching back to a junction is lossless.
    const destinations = (d, i) => arms(d).filter(to => d.geometry !== 'segment' || to !== i)
        .map(to => ({ to, index: slot(i, to) }));
    const visibleCounts = d => arms(d).flatMap(i => destinations(d, i).map(({ index }) => d.counts[index]));
    // Exclusions belong to directed slots, independent of the drawn lanes,
    // current geometry, period and volume type. Never erase recorded values.
    const isExcluded = (d, index) => !!d.excluded?.includes(index);
    function setExcluded(d, index, excluded) {
        const slots = new Set(d.excluded);
        if (excluded) slots.add(index);
        else slots.delete(index);
        if (slots.size) d.excluded = [...slots].sort((a, b) => a - b);
        else delete d.excluded;
    }
    const visibleLanes = (d, i) => d.geometry === 'segment' ? d.lanes[i].map(() => 'S') : d.lanes[i];
    function validAngles(d) {
        const angles = arms(d).map(i => bearing(d, i)).sort((a, b) => a - b);
        return angles.every((v, i) => (angles[i + 1] ?? angles[0] + 360) - v >= 30);
    }
    const number = id => String(id).padStart(2, '0');
    const title = data => data.name.trim() || (data.geometry === 'segment' ? 'ช่วงถนน ' : 'ทางแยก ') + number(data.id);
    const times = data => data.period === 'both' ? ['am', 'pm'] : [data.period];
    const hasTurn = (data, leg, turn) => leg !== data.missing && (leg + turn + 1) % 4 !== data.missing;
    const keys = (time, extra) => extra === 'none' ? [time] : [time, time + extra + 'In', time + extra + 'Out'];
    const countKeys = ['am', 'pm'].flatMap(t => [...keys(t, 'project'), ...keys(t, 'construction').slice(1)]);
    const pane = map.createPane('tmcPane');
    pane.style.zIndex = 660;
    let draft, draftPin, initialDraft, activeLeg, placement = false;
    // Invalid text belongs to the editor only. The diagram always reads the
    // last valid count, even when rotating a road rebuilds the input table.
    const invalidCounts = new Map();
    const mini = getEl('tmc-mini');
    const smallEditor = matchMedia('(max-width: 740px), (max-height: 540px)');
    function updateMini() {
        mini.replaceChildren();
        if (smallEditor.matches) mini.append(getEl('tmc-preview').firstElementChild.cloneNode(true));
    }
    smallEditor.onchange = () => { if (editor.open) updateMini(); };

    function normalize(row) {
        const { id, point, offset, angle, size, missing, period, extra, style } = row || {};
        const badgeOffset = pixelOffset(row?.badgeOffset);
        if (!Number.isSafeInteger(id) || id < 1 || !Number.isFinite(point?.lat) || Math.abs(point.lat) > 90 ||
            !Number.isFinite(point.lng) || Math.abs(point.lng) > 180) return null;
        const geometry = typeof row.geometry === 'string' && Object.hasOwn(bearings, row.geometry) ? row.geometry : 'standard';
        const excluded = Array.isArray(row.excluded) ? [...new Set(row.excluded.filter(i =>
            Number.isInteger(i) && i >= 0 && i < 36))].sort((a, b) => a - b) : [];
        const counts = Array.from({ length: geometry === 'five' || geometry === 'six' || row.counts?.length > 16 ? 36 : 16 }, (_, i) => {
            const values = {};
            for (const key of countKeys) {
                const value = row.counts?.[i]?.[key];
                if (Number.isSafeInteger(value) && value >= 0 && value <= 999999) values[key] = value;
            }
            return values;
        });
        return {
            id, point: latLngPlain(point), name: String(row.name ?? '').slice(0, 48),
            ...(validPinId(row.pinId) && { pinId: row.pinId }),
            offset: pixelOffset(offset) || [210, -100],
            ...(row.positionLocked === true && { positionLocked: true }),
            ...(row.layoutLocked === true && { layoutLocked: true }),
            ...(badgeOffset && { badgeOffset }),
            angle: Number.isInteger(angle) && Math.abs(angle) <= angleLimit(geometry) ? angle : 0,
            size: Number.isInteger(size) && size >= 120 && size <= 720 ? size : 320,
            missing: geometry === 'standard' && Number.isInteger(missing) && missing >= 0 && missing < 4 ? missing : -1,
            geometry,
            angles: codes.map((_, i) => {
                const angle = row.angles?.[i];
                return Number.isInteger(angle) && angle >= 0 && angle < 360 ? angle : null;
            }),
            lanes: codes.map((_, i) => Array.isArray(row.lanes?.[i]) ?
                row.lanes[i].slice(0, 6).filter(k => typeof k === 'string' && Object.hasOwn(laneTypes, k)) : []),
            style: style === 'single' ? 'single' : 'double',
            period: Object.keys(periods).includes(period) ? period : 'am',
            extra: Object.keys(extras).includes(extra) ? extra : 'none',
            ...(excluded.length && { excluded }),
            counts
        };
    }

    // A blank count is unknown, never an implicit zero or part of a calculated total.
    function labelLines(data, values) {
        let hasExtra = false;
        const parts = times(data).map(time => {
            const [base, enter, exit] = keys(time, data.extra).map(key => values[key]);
            const groups = [];
            if (base != null) groups.push(base.toLocaleString('en-US'));
            if (enter != null) groups.push(`<tspan fill="${inColor.value}">+${enter.toLocaleString('en-US')}</tspan>`);
            if (exit != null) groups.push(`<tspan fill="${outColor.value}">+${exit.toLocaleString('en-US')}</tspan>`);
            if (enter != null || exit != null) hasExtra = true;
            return groups;
        });
        if (!parts.some(groups => groups.length)) return null;
        if (parts.length === 1 || hasExtra) return parts;
        return [[(parts[0][0] ?? '–') + ' (' + (parts[1][0] ?? '–') + ')']];
    }

    // Each arm is drawn from the bottom looking towards the centre, then rotated.
    // The perpendicular road width determines the mouth and the arrow setback.
    function road(data, widths) {
        const [x, y] = widths;
        let d = '';
        for (let leg = 0; leg < 4; leg++) {
            if (leg === data.missing) continue;
            if (data.style === 'single') {
                d += ['M0 0V-220', 'M0 0H220', 'M0 0V220', 'M0 0H-220'][leg];
                continue;
            }
            // One rounded corner per pair of adjacent arms.
            if ((leg + 1) % 4 === data.missing) continue;
            const sx = leg < 2 ? 1 : -1, sy = leg === 0 || leg === 3 ? -1 : 1;
            const ex = Math.sqrt(220 ** 2 - y ** 2), ey = Math.sqrt(220 ** 2 - x ** 2);
            d += `M${sx * ex} ${sy * y}H${sx * (x + 10)}Q${sx * x} ${sy * y} ${sx * x} ${sy * (y + 10)}V${sy * ey}`;
        }
        if (data.style === 'double' && data.missing !== -1) {
            const vertical = data.missing % 2 === 1;
            const side = (data.missing === 0 || data.missing === 3 ? -1 : 1) * (vertical ? x : y);
            const edge = Math.sqrt(220 ** 2 - side ** 2);
            d += vertical ? `M${side} ${-edge}V${edge}` : `M${-edge} ${side}H${edge}`;
        }
        return `<path d="${d}" fill="none" stroke="#88949e" stroke-width="2.4"/>`;
    }

    // Explicit tips keep the same geometry when many inline SVGs share the page.
    function arrow(turn) {
        const [d, x, y, angle] = [
            ['M0 0V-17Q0 -26 -9 -26H-12', -17, -26, -90],
            ['M0 0V-22', 0, -26, 0],
            ['M0 0V-17Q0 -26 9 -26H12', 17, -26, 90],
            ['M-7 0V-18A7 7 0 0 1 7 -18V-7', 7, -1, 180]
        ][turn];
        return `<path d="${d}" fill="none" stroke="#111" stroke-width="3.1" stroke-linecap="round"/>
            <path d="M0 0L-4.8 11L0 9L4.8 11Z" transform="translate(${x} ${y}) rotate(${angle})" fill="#111"/>`;
    }

    const measure = document.createElement('canvas').getContext('2d');
    function fitText(text, size, space, font) {
        measure.font = 'bold ' + size + 'px ' + font;
        const width = measure.measureText(text).width;
        return width > space ? ` textLength="${space}" lengthAdjust="spacingAndGlyphs"` : '';
    }

    // Local coordinates face the junction from below, as in the four-arm template.
    // A shared stem and separate SVG tips keep combined lane arrows on one baseline.
    function laneStrip(lanes, left, top, width, height) {
        if (!lanes.length) return '';
        const cell = width / lanes.length;
        const branches = {
            L: 'M0 7V3Q0 0 -3 0H-8M-5 -3L-8 0L-5 3',
            S: 'M0 7V-8M-3 -5L0 -8L3 -5',
            R: 'M0 7V3Q0 0 3 0H8M5 -3L8 0L5 3',
            U: 'M-4 7V-3A4 4 0 0 1 4 -3V4M1 1L4 4L7 1',
            RU: 'M-5 7V-3A3.5 3.5 0 0 1 2 -3V5M0 3L2 5L4 3M2 -2H8M6 -4L8 -2L6 0'
        };
        let strip = `<rect width="${width}" height="${height}" rx="3" fill="#405467"/>`;
        lanes.forEach((key, j) => {
            const path = branches[key] || [...key].map(k => branches[k]).join('');
            if (j) strip += `<path d="M${j * cell} 3v${height - 6}" stroke="#acb9c5"/>`;
            strip += `<path data-lane="${key}" transform="translate(${(j + .5) * cell} ${height / 2}) scale(${Math.min(cell, height) / 22})"
                d="${path}" fill="none" stroke="white" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
        });
        return `<g data-lanes="${lanes.length}" transform="translate(${left} ${top})">${strip}</g>`;
    }

    const radians = degrees => degrees * Math.PI / 180;

    // Use the standard turn glyphs for orthogonal exits. At other bearings
    // the tip follows the actual exit rather than the order of the arm IDs.
    function movementArrow(delta) {
        if (delta === 0) return arrow(3);
        if (delta % 90 === 0) return arrow(delta / 90 - 1);
        const turn = delta - 180, a = radians(turn);
        const x = 8 * Math.sign(turn) * (1 - Math.cos(a)), y = -16 - 8 * Math.abs(Math.sin(a));
        const tx = x + 10 * Math.sin(a), ty = y - 10 * Math.cos(a);
        return `<path d="M0 0V-16A8 8 0 0 ${turn > 0 ? 1 : 0} ${x} ${y}l${3 * Math.sin(a)} ${-3 * Math.cos(a)}" fill="none" stroke="#111" stroke-width="3.1" stroke-linecap="round"/>
            <path d="M0 0L-4.8 11L0 9L4.8 11Z" transform="translate(${tx} ${ty}) rotate(${turn})" fill="#111"/>`;
    }

    // A roundabout is a circulating roadway with flared entries. Join each
    // edge to the outer radius tangentially, even for uneven approach angles.
    const outerRadius = 92;
    function ringCorner(angle, next, gap, xy) {
        const radius = outerRadius;
        const fillet = Math.min(17, radius * Math.sin(radians(gap / 2)) * .32);
        const width = Math.min(52, (radius + fillet) * Math.sin(radians(Math.min(42, gap * .39))) - fillet);
        const phi = Math.asin((width + fillet) / (radius + fillet));
        const trim = phi * 180 / Math.PI;
        const tangent = (radius + fillet) * Math.cos(phi);
        const end = Math.sqrt(220 ** 2 - width ** 2);
        const curve = `A${fillet} ${fillet} 0 0 0 `;
        const edge = `M${xy(angle, end, width)}L${xy(angle, tangent, width)}` +
            curve + xy(angle + trim, radius, 0) +
            `A${radius} ${radius} 0 ${gap - 2 * trim > 180 ? 1 : 0} 1 ${xy(next - trim, radius, 0)}` +
            curve + xy(next, tangent, -width) + 'L' + xy(next, end, -width);
        return { gap, width, join: radius, edge };
    }

    function ringRoad(double) {
        const rim = double ? 'none' : '#88949e';
        let ring = `<g data-roundabout=""><circle r="${outerRadius}" fill="#f3f6f8" stroke="${rim}" stroke-width="2.4"/>
            <circle r="49" fill="white" stroke="#88949e" stroke-width="2.4"/>`;
        for (const a of [0, 90, 180, 270]) {
            ring += `<g transform="rotate(${a})" fill="#647a8b">
                <path d="M-35 -60.62A70 70 0 0 1 27 -64.58" fill="none" stroke="#647a8b" stroke-width="3.3"/>
                <path d="M35 -60.62L20 -61L24 -66L25 -72Z"/></g>`;
        }
        return ring + '</g>';
    }

    // Each neighbouring pair owns one rounded corner. Limit its setback
    // so an acute pair cannot consume the adjacent arrows or number columns.
    function radialDiagram(data, highlight, labels) {
        if (!validAngles(data)) return '<text text-anchor="middle" fill="#ae281e" font-size="18">ปรับมุมแต่ละขาให้ห่างกันอย่างน้อย 30°</text>';
        const double = data.style === 'double';
        const legs = arms(data).map(i => {
            const angle = bearing(data, i);
            const moves = destinations(data, i).flatMap(({ to, index }) => {
                if (isExcluded(data, index)) return [];
                const lines = labels(data, data.counts[index], index);
                const delta = turnDelta(data, i, to);
                return lines ? [{ to, lines, delta }] : [];
            }).sort((a, b) => (a.delta || 360) - (b.delta || 360));
            return { i, angle, moves };
        }).sort((a, b) => a.angle - b.angle);
        const maxCount = Math.max(...legs.map(leg => leg.moves.length));
        const round = data.geometry === 'round', divided = twoWay(data.geometry);
        const half = divided ? 77 : Math.max(48, Math.min(78, maxCount * 14 + 7));
        const xy = (angle, r, side) => {
            const a = radians(angle);
            return [r * Math.sin(a) + side * Math.cos(a), -r * Math.cos(a) + side * Math.sin(a)].join(' ');
        };
        let edges = '';
        const corners = legs.map(({ angle }, k) => {
            const next = legs[(k + 1) % legs.length].angle;
            const gap = (next - angle + 360) % 360;
            if (round && double) {
                const corner = ringCorner(angle, next, gap, xy);
                edges += corner.edge;
                return corner;
            }
            const tangent = Math.tan(radians(Math.min(gap, 180) / 2));
            const width = Math.min(half, 100 * tangent);
            const join = width / tangent;
            const end = Math.sqrt(220 ** 2 - width ** 2);
            if (double) {
                const control = gap > 180 ? '0 0' : xy(angle, join, width);
                edges += `M${xy(angle, end, width)}L${xy(angle, join + 10, width)}Q${control} ${xy(next, join + 10, -width)}L${xy(next, end, -width)}`;
            } else {
                const cut = round ? outerRadius : data.geometry === 'uturn' ? 26 : 0;
                edges += `M${xy(angle, cut, 0)}L${xy(angle, 220, 0)}`;
            }
            return { gap, width, join };
        });
        let svg = `<path d="${edges}" fill="none" stroke="#88949e" stroke-width="2.4"/>`;
        if (round) svg = ringRoad(double) + svg;
        if (divided && double) {
            // The opening in the median marks the U-turn. Only counted
            // movements get arrows; a through segment has no median opening.
            if (data.geometry === 'segment') {
                svg += '<path d="M0 -218V218" stroke="#a4afb9" stroke-dasharray="12 8" stroke-width="2"/>';
            } else {
                for (const leg of legs) svg += `<path transform="rotate(${leg.angle})" d="M0 -217V-32" stroke="#bac5cd" stroke-width="8" stroke-linecap="round"/>`;
            }
        }
        legs.forEach(({ i, angle, moves }, k) => {
            const left = corners[k], right = corners[(k + legs.length - 1) % legs.length];
            const heading = headingOf(data, i);
            const gap = Math.min(left.gap, right.gap);
            const spread = Math.tan(radians(Math.min(85, left.gap)));
            const leftEdge = double ? -left.width + 4 : -Math.min(110, 88 * spread);
            const rightEdge = double ? (divided ? -8 : right.width - 4) : -5;
            const width = rightEdge - leftEdge;
            const count = Math.max(1, moves.length);
            const pitch = Math.min(33, width / count);
            const middle = double ? (leftEdge + rightEdge) / 2 : rightEdge - pitch * count / 2;
            const join = double ? Math.max(left.join, right.join) + 3 : (pitch * count + 5) / spread + 5;
            const base = round ? outerRadius + 5 : divided ? 32 : 43;
            let start = Math.max(join, base);
            svg += `<g data-arm="${codes[i]}" transform="rotate(${180 + angle})">`;
            const lanes = visibleLanes(data, i);
            if (lanes.length) {
                const slope = Math.tan(radians(Math.min(gap / 2, 80)));
                const centered = double && !divided;
                const available = centered ? Math.min(2 * (Math.min(left.width, right.width) - 4), 140 * slope)
                    : Math.min(width, 66 * spread + rightEdge - 3);
                const w = Math.min(24 * lanes.length, available);
                const y = Math.max(base, centered ? (w / 2 + 2) / slope : (w - rightEdge + 3) / spread);
                const h = Math.min(21, w / lanes.length + 3);
                svg += laneStrip(lanes, centered ? -w / 2 : rightEdge - w, y, w, h);
                start = Math.max(start, y + h + 4);
            }
            // Keep nearby arms in disjoint sectors. The text runs along the
            // approach, with AM and PM sharing a column for each movement.
            const scale = Math.min(1, pitch / 29);
            const dy = start + 31 * scale;
            if (highlight === i) svg += `<rect x="${leftEdge}" y="${start}" width="${width}" height="${35 * scale}" rx="5" fill="#0f92bb" opacity=".10"/>`;
            moves.forEach(({ to, lines, delta }, j) => {
                const x = middle + (j - (moves.length - 1) / 2) * pitch;
                const size = Math.min(lines.length === 2 ? 15 : 22, (pitch - 2) / (lines.length * 1.06));
                const radius = heading < 53 || heading > 307 ? 195 : 211;
                const space = Math.max(10, Math.floor(Math.sqrt(radius ** 2 - (Math.abs(x) + pitch / 2) ** 2) - dy - 6));
                // Centre the asymmetric bend inside its own column, including
                // the right turn immediately beside a U-turn.
                const shift = delta ? Math.sign(180 - delta) * Math.min(8, Math.abs(180 - delta) / 10) * scale : 0;
                svg += `<g data-move="${codes[i]}-${codes[to]}" transform="translate(${x} ${dy})">
                    <title>${armName(data, i)} → ${armName(data, to)}</title>
                    <g data-turn="${delta}" transform="translate(${shift} 0) scale(${scale})">${movementArrow(delta)}</g>
                    ${volumeLabels(lines, size, space, heading)}</g>`;
            });
            svg += '</g>';
        });
        return svg;
    }

    function volumeLabels(lines, size, space, heading) {
        // Read outwards from the arrow: base, incoming, outgoing. On the
        // left, reverse whole groups and separate adjacent numbers, never digits.
        const flip = heading > 180;
        const labels = lines.map((groups, index) => {
            const value = (flip ? groups.slice().reverse() : groups).join(' ') || '–';
            const line = index === 1 ? '(' + value + ')' : value;
            const y = size * (0.34 + (index - (lines.length - 1) / 2) * 1.05);
            const fit = fitText(line.replace(/<[^>]+>/g, ''), size, space, 'Arial');
            return `<text y="${y}" font-family="Arial" font-size="${size}" text-anchor="${flip ? 'end' : 'start'}"${fit}>${line}</text>`;
        }).join('');
        return `<g transform="translate(0 6) rotate(${flip ? -90 : 90})" fill="#142531">${labels}</g>`;
    }

    function diagram(data, highlight = -1, labels = labelLines) {
        const double = data.style === 'double';
        const rows = directions.map((_, i) => turns.flatMap((_, k) => {
            const index = i * 4 + k;
            if (isExcluded(data, index)) return [];
            const lines = hasTurn(data, i, k) && labels(data, data.counts[index], index);
            return lines ? [{ turn: k, lines }] : [];
        }));
        const paired = rows.some(row => row.some(entry => entry.lines.length > 1));
        const dense = data.period === 'both' || data.extra !== 'none';
        const spacing = paired ? 31 : dense ? 22 : 25;
        const scale = dense ? 0.82 : 1;
        const widths = [0, 1].map(i => {
            const n = Math.max(1, rows[i].length, rows[i + 2].length);
            return Math.max(48, (n - 1) * spacing * (paired ? 0.65 : 0.9) + (dense ? 24 : 28));
        });
        const custom = radial(data);
        let art = custom ? radialDiagram(data, highlight, labels) : road(data, widths);
        if (!custom) rows.forEach((row, i) => {
            if (i === data.missing) return;
            const half = widths[i % 2], mouth = double ? widths[1 - i % 2] + 10 : 28;
            // In single-line mode the centreline borders the inbound lanes on
            // their right. Allow for the full bend of the innermost turn.
            const inside = row.at(-1)?.turn === 2 ? 17 * scale + 10 : 23;
            const dy = mouth + (26 + 14) * scale;
            const heading = headingOf(data, i);
            art += `<g transform="rotate(${180 + i * 90})">`;
            if (highlight === i) {
                const w = double ? half - 3 : 142;
                art += `<rect x="${-w}" y="${mouth}" width="${double ? w * 2 : w - 5}" height="48" rx="6" fill="#0f92bb" opacity=".10"/>`;
            }
            // Lane symbols are an overlay, never a reason to switch templates.
            if (data.lanes[i].length) {
                const w = Math.min(68, 23 * data.lanes[i].length);
                art += double ? laneStrip(data.lanes[i], -w / 2, 37, w, 20)
                    : laneStrip(data.lanes[i], -w - 4, 3, w, 15);
            }
            row.forEach(({ turn, lines }, j) => {
                const dx = double ? -half + 22 * scale + spacing * j
                    : -inside - (row.length - 1 - j) * (paired ? 34 : dense ? 27 : 32);
                const beforeUTurn = turn === 2 && row[j + 1]?.turn === 3;
                const arrowWidth = beforeUTurn ? 0.8 : 1;
                const size = lines.length > 1 ? 15 : dense ? 19 : 22;
                // Keep the top arm below the name strip and the others inside the circular rim.
                const radius = Math.sqrt((i === 0 ? 195 : 210) ** 2 - (Math.abs(dx) + size * lines.length / 2) ** 2);
                const space = Math.floor(radius - dy - 6);
                art += `<g data-move="${i}-${turn}" transform="translate(${dx} ${dy})">
                    <g transform="scale(${scale * arrowWidth} ${scale})">${arrow(turn)}</g>
                    ${volumeLabels(lines, size, space, heading)}</g>`;
            });
            art += '</g>';
        });
        // Comparison sheets provide a shared caption for all three circles.
        if (labels !== labelLines) return `<svg xmlns="http://www.w3.org/2000/svg" width="904" height="904"
            viewBox="-226 -226 452 452" font-weight="600" aria-hidden="true">
            <circle r="220" fill="white"/><g transform="rotate(${data.angle})">${art}</g>
            <circle r="220" fill="none" stroke="${navy}" stroke-width="3"/></svg>`;
        const name = title(data), font = 'Sarabun, Tahoma, sans-serif';
        const fit = fitText(name, 24, 205, font);
        return `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" viewBox="-226 -252 452 478"
            font-family="${font}" font-weight="600" aria-label="${escapeHtml(name)}" role="img">
            <circle r="223" fill="white" stroke="white" stroke-width="4"/>
            <g transform="rotate(${data.angle})">${art}</g>
            <circle r="220" fill="none" stroke="${navy}" stroke-width="3"/>
            <rect x="-147" y="-247" width="294" height="47" rx="23.5" fill="${navy}"/>
            <path d="M-80 -237v27" stroke="#668096" stroke-width="1.5"/>
            <text x="-114" y="-215" font-size="22" text-anchor="middle" fill="#9fe9e2">${number(data.id)}</text>
            <text x="32" y="-215" font-size="24" text-anchor="middle" fill="white"${fit}>${escapeHtml(name)}</text></svg>`;
    }

    // Diagram IDs are local to a scenario. Compare the same directed slots
    // only when their location, active arms and actual headings also match.
    function comparison(before, after, time) {
        if (!before || !after) return { error: 'ไม่มีเลขวงนี้ในชุด' + (before ? 'หลัง' : 'ก่อน') };
        if (before.id !== after.id) return { error: 'เลขวงไม่ตรงกัน' };
        if (!L.latLng(before.point).equals(after.point)) return { error: 'เลขวงตรงกันแต่พิกัดต่างกัน' };
        const legs = arms(before);
        if (before.geometry !== after.geometry || before.missing !== after.missing ||
            !validAngles(before) || !validAngles(after) || legs.some(i => headingOf(before, i) !== headingOf(after, i))) {
            return { error: 'รูปถนน ขาที่เปิด หรือทิศทางของขาไม่ตรงกัน' };
        }
        const signed = new Intl.NumberFormat('en-US', { signDisplay: 'exceptZero', maximumFractionDigits: 1 });
        const changes = new Map();
        for (const from of legs) {
            for (const { to, index } of destinations(before, from)) {
                const excluded = [before, after].map(d => !!d.excluded?.includes(index));
                const values = [before, after].map((d, i) => excluded[i] ? undefined : d.counts[index][time]);
                const row = { values, excluded, direction: codes[from] + ' → ' + codes[to],
                    name: armName(before, from) + ' → ' + (from === to ? 'กลับรถ' : armName(before, to)) };
                if (values.every(Number.isFinite)) {
                    const diff = values[1] - values[0];
                    row.delta = diff;
                    row.change = signed.format(diff);
                    row.color = diff > 0 ? '#b33e12' : diff < 0 ? '#145db2' : navy;
                    // A zero denominator has no percentage, even for 0 → 0.
                    row.percent = '–';
                    if (values[0]) {
                        const pct = diff * 100 / values[0];
                        row.percent = (diff && Math.abs(pct) < .05
                            ? pct.toLocaleString('en-US', { signDisplay: 'exceptZero', maximumFractionDigits: 4 })
                            : signed.format(pct)) + '%';
                    }
                }
                changes.set(index, row);
            }
        }
        function draw(data, column) {
            const isChange = column === 2;
            return diagram({ ...data, period: isChange ? 'both' : time, extra: 'none' }, -1, (_, values, index) => {
                const row = changes.get(index);
                if (!row) return null;
                if (!isChange) {
                    const value = row.values[column];
                    return Number.isFinite(value) ? [[value.toLocaleString('en-US')]] : null;
                }
                if (row.delta == null) return null;
                return [row.change, row.percent].map(value => ['<tspan fill="' + row.color + '">' + value + '</tspan>']);
            });
        }
        return { rows: [...changes.values()], charts: [draw(before, 0), draw(after, 1), draw(after, 2)] };
    }

    // Both markers use the same geographical point. Only the icon's pixel
    // anchor changes on drop, so zooming or framing a report keeps the layout.
    function leader(data, offset) {
        const [x, y] = offset, [bx, by] = data.badgeOffset || [0, 0];
        const length = Math.hypot(x - bx, y - by);
        const angle = Math.atan2(y - by, x - bx) * 180 / Math.PI;
        const left = Math.min(0, x, bx) - 18, top = Math.min(0, y, by) - 18;
        const width = Math.max(0, x, bx) - left + 18, height = Math.max(0, y, by) - top + 18;
        const line = length > data.size / 2 + 20 ? `<g transform="translate(${bx} ${by}) rotate(${angle})">
            <path d="M16 0H${length}" stroke="white" stroke-width="5"/>
            <path d="M18 0H${length}" stroke="${navy}" stroke-width="2"/>
            <path d="M14 0L26 -5L23 0L26 5Z" fill="${navy}"/></g>` : '';
        // Keep CSS positioning off the SVG itself (also serialized by html2canvas).
        return `<div style="position:absolute;left:${left}px;top:${top}px;width:${width}px;height:${height}px">
            <svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${left} ${top} ${width} ${height}">
            ${pinLink(bx, by)}${line}<circle cx="${bx}" cy="${by}" r="12" stroke="white" stroke-width="2" fill="${navy}"/>
            <text x="${bx}" y="${by + 4}" font-family="Arial" font-size="11" font-weight="bold" fill="white" text-anchor="middle">${number(data.id)}</text></svg></div>`;
    }

    function iconAnchor(data) {
        return [data.size / 2 - data.offset[0], data.size * 252 / 452 - data.offset[1]];
    }

    // Resize the offset icon in place. Replacing a Leaflet icon between
    // pointerdown and pointerup would drop pointer capture and restart drag.
    const sizer = getEl('tmc-sizer'), sizeControl = getEl('tmc-scale');
    let sizingId = null;

    // Alignment changes icon offsets only. All positions below are map pixels,
    // never the geographical coordinates of the surveyed intersection.
    const alignPanel = getEl('align-panel'), alignItems = getEl('align-items');
    const alignMode = getEl('align-mode'), alignSize = getEl('align-size'), alignNote = getEl('align-note');
    const selected = new Set();
    const guides = [getEl('align-guide-x'), getEl('align-guide-y')];
    const chosen = () => [...selected].map(id => records.get(id)).filter(Boolean);
    const unlocked = () => chosen().filter(r => !r.data.layoutLocked);
    const centerOf = (data, offset = data.offset) => map.latLngToContainerPoint(data.point).add(offset);

    function endAlign() {
        for (const record of chosen()) record.bubble.getElement()?.classList.remove('align-selected');
        selected.clear();
        alignPanel.hidden = true;
        alignItems.replaceChildren();
        guides.forEach(line => { line.hidden = true; });
    }
    function refreshAlign(message) {
        const movable = unlocked(), locked = selected.size - movable.length;
        for (const button of alignItems.children) {
            const id = Number(button.value), { data, bubble } = records.get(id);
            button.setAttribute('aria-pressed', String(selected.has(id)));
            button.textContent = number(id) + (data.layoutLocked ? ' · ล็อก' : '');
            bubble.getElement()?.classList.toggle('align-selected', selected.has(id));
        }
        getEl('align-count').textContent = 'เลือก ' + selected.size + '/' + records.size + ' วง';
        getEl('align-all').textContent = selected.size === records.size ? 'เลิกเลือก' : 'เลือกทั้งหมด';
        getEl('align-lock').disabled = getEl('align-equal').disabled = alignSize.disabled = !movable.length;
        getEl('align-unlock').disabled = !locked;
        const distribute = alignMode.value.startsWith('space');
        getEl('align-apply').disabled = movable.length < (distribute ? 3 : 2);
        const hint = distribute ? 'เลือกอย่างน้อย 3 วง คงวงริมทั้งสองไว้' : 'แตะวงหรือเลขเพื่อเลือก จัดตามวงแรกที่เลือก';
        alignNote.textContent = message || hint + (locked ? ' · ข้ามวงที่ล็อก ' + locked + ' วง' : '');
    }
    function selectCircle(id) {
        if (!selected.delete(id)) {
            if (!unlocked().length) alignSize.value = records.get(id).data.size;
            selected.add(id);
        }
        refreshAlign();
    }
    function openAlign() {
        endSizing();
        endAlign();
        if (study.busy || !records.size) return;
        for (const { data } of records.values()) {
            const button = L.DomUtil.create('button', '', alignItems);
            button.type = 'button';
            button.value = data.id;
            button.title = title(data);
            button.onclick = () => selectCircle(data.id);
        }
        alignSize.value = records.values().next().value.data.size;
        alignPanel.hidden = false;
        refreshAlign();
    }
    getEl('tmc-align').onclick = () => { showBubbles(); openAlign(); };
    getEl('frame-align').onclick = () => alignPanel.hidden ? openAlign() : endAlign();
    getEl('align-done').onclick = endAlign;
    alignMode.onchange = () => refreshAlign();
    getEl('align-all').onclick = () => {
        if (selected.size === records.size) selected.clear();
        else for (const id of records.keys()) selected.add(id);
        refreshAlign();
    };
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !alignPanel.hidden) endAlign(); });
    function finishAlign(message) {
        refreshAlign(message);
        scheduleReportCheck();
        if (!exportLayout) commitSize();
    }
    function lockSelected(lock) {
        for (const { data, bubble } of chosen()) {
            if (lock) data.layoutLocked = true;
            else delete data.layoutLocked;
            bubble.options.draggable = !lock;
            bubble.setIcon(bubbleIcon(data));
            if (lock) bubble.dragging?.disable();
            else bubble.dragging?.enable();
        }
        if (!exportLayout) refreshList();
        finishAlign(lock ? 'ล็อกตำแหน่งและขนาดแล้ว ข้อมูลจราจรยังแก้ไขได้' : 'ปลดล็อกแล้ว');
    }
    getEl('align-lock').onclick = () => lockSelected(true);
    getEl('align-unlock').onclick = () => lockSelected(false);
    getEl('align-equal').onclick = () => {
        if (!alignSize.reportValidity()) return;
        const size = alignSize.valueAsNumber;
        for (const record of unlocked()) {
            applySize(record, size);
            record.data.positionLocked = true;
        }
        finishAlign('ปรับ ' + unlocked().length + ' วงเป็น ' + size + ' px แล้ว');
    };
    getEl('align-apply').onclick = () => {
        const mode = alignMode.value, distribute = mode.startsWith('space');
        const axis = ['y', 'top', 'bottom', 'space-y'].includes(mode) ? 'y' : 'x';
        const edge = ['top', 'left'].includes(mode) ? -1 : ['right', 'bottom'].includes(mode) ? 1 : 0;
        const items = unlocked().map(record => ({ record, center: centerOf(record.data)[axis], size: record.data.size }));
        if (items.length < (distribute ? 3 : 2)) return;
        let gap = 0;
        if (distribute) {
            items.sort((a, b) => a.center - b.center);
            const first = items[0], last = items.at(-1);
            gap = (last.center - first.center + (first.size + last.size) / 2 -
                items.reduce((sum, item) => sum + item.size, 0)) / (items.length - 1);
            if (gap < 0) return refreshAlign('พื้นที่ไม่พอ ลากวงริมออกห่างกันหรือย่อวงก่อน');
        }
        let start = items[0].center - items[0].size / 2;
        const target = items[0].center + edge * items[0].size / 2;
        // Validate the whole group before moving any circle.
        for (const item of items) {
            const data = item.record.data;
            const next = distribute ? start + item.size / 2 : target - edge * item.size / 2;
            const offset = data.offset.slice();
            offset[axis === 'x' ? 0 : 1] += Math.round(next - item.center);
            item.offset = keepClear(data, offset);
            if (item.offset.some((v, i) => v !== offset[i])) {
                return refreshAlign('วง ' + number(data.id) + ' จะบังจุดสำรวจ ลากให้ห่างแล้วลองใหม่');
            }
            start += gap + item.size;
        }
        for (const { record, size, offset } of items) {
            applySize(record, size, offset);
            record.data.positionLocked = true;
        }
        finishAlign('จัด ' + items.length + ' วงแล้ว · ' + alignMode.selectedOptions[0].textContent);
    };
    function snapOffset(data, offset) {
        if (alignPanel.hidden || !getEl('align-snap').checked) return offset;
        const p = centerOf(data, offset), result = offset.slice();
        const bounds = map.getContainer().getBoundingClientRect();
        const area = exportLayout ? exportArea() : bounds;
        const neighbors = [...records.values()].filter(r => r.data !== data).map(({ data }) =>
            ({ center: centerOf(data), radius: data.size / 2 }));
        for (const [i, axis] of ['x', 'y'].entries()) {
            const prop = i ? 'top' : 'left';
            let best = 7, line;
            const consider = (pos, edge = 0) => {
                const delta = pos - p[axis] - edge * data.size / 2;
                if (Math.abs(delta) < Math.abs(best)) { best = delta; line = pos; }
            };
            consider(area[prop] - bounds[prop] + (i ? area.height : area.width) / 2);
            for (const { center, radius } of neighbors) {
                for (const edge of [0, -1, 1]) consider(center[axis] + edge * radius, edge);
            }
            guides[i].hidden = line == null;
            if (line != null) {
                result[i] += Math.round(best);
                guides[i].style[prop] = (bounds[prop] + line) + 'px';
            }
        }
        return result;
    }

    function applySize(record, size, offset = record.data.offset) {
        if (record.data.layoutLocked) return;
        scheduleReportCheck();
        const { data, bubble, target } = record;
        data.size = size;
        data.offset = keepClear(data, offset);
        const icon = bubble.getElement(), anchor = iconAnchor(data);
        const height = size * 478 / 452;
        bubble.options.icon.options.iconSize = [size, height];
        bubble.options.icon.options.iconAnchor = anchor;
        if (icon) Object.assign(icon.style, {
            width: size + 'px', height: height + 'px',
            marginLeft: -anchor[0] + 'px', marginTop: -anchor[1] + 'px'
        });
        const line = leader(data, data.offset);
        target.options.icon.options.html = line;
        if (target.getElement()) target.getElement().innerHTML = line;
    }

    function endSizing() {
        sizer.hidden = true;
        sizingId = null;
    }
    function openSizing(data) {
        endAlign();
        if (data?.layoutLocked || !data && ![...records.values()].some(r => !r.data.layoutLocked)) {
            showToast('วงถูกล็อกอยู่ · ปลดล็อกในเมนูจัดแนววงก่อนปรับขนาด');
            return;
        }
        sizingId = data?.id ?? null;
        getEl('tmc-modes').hidden = !!data;
        sizeMode(false);
        getEl('tmc-size-label').textContent = data ? 'วง ' + number(data.id) : 'ทุกวง';
        sizeControl.value = data?.size ?? records.values().next().value.data.size;
        getEl('tmc-scale-value').textContent = sizeControl.value + ' px';
        sizer.hidden = false;
    }
    function sizeMode(relative) {
        getEl('tmc-equal').setAttribute('aria-pressed', String(!relative));
        getEl('tmc-relative').setAttribute('aria-pressed', String(relative));
        sizeControl.hidden = getEl('tmc-scale-value').hidden = relative;
        for (const [id, sign, action] of [['tmc-less', '−', 'ย่อ'], ['tmc-more', '+', 'ขยาย']]) {
            getEl(id).textContent = sign + (relative ? '10%' : '');
            getEl(id).setAttribute('aria-label', action + (relative ? 'ทุกวง 10%' : 'วง'));
        }
    }
    getEl('tmc-relative').onclick = () => sizeMode(true);
    getEl('tmc-equal').onclick = () => openSizing();
    function resizeTo(size) {
        size = Math.min(720, Math.max(120, Math.round(size)));
        sizeControl.value = size;
        getEl('tmc-scale-value').textContent = size + ' px';
        if (sizingId == null) records.forEach(record => applySize(record, size));
        else applySize(records.get(sizingId), size);
    }
    function commitSize() {
        recordHistory();
        autosaveNow();
    }
    sizeControl.oninput = () => resizeTo(+sizeControl.value);
    sizeControl.onchange = commitSize;
    for (const [id, step] of [['tmc-less', -20], ['tmc-more', 20]]) {
        getEl(id).onclick = () => {
            if (sizingId == null && sizeControl.hidden) {
                const factor = step > 0 ? 1.1 : .9;
                records.forEach(record => applySize(record, Math.max(120, Math.min(720, Math.round(record.data.size * factor)))));
            } else resizeTo(+sizeControl.value + step);
            commitSize();
        };
    }
    getEl('tmc-size-close').onclick = endSizing;
    map.on('click', endSizing);
    controlsContainer.addEventListener('click', event => {
        endSizing();
        if (!event.target.closest('#align-panel, #frame-align')) endAlign();
    }, true);
    document.addEventListener('keydown', e => { if (e.key === 'Escape') endSizing(); });

    function resizeHandle(data, content) {
        const handle = L.DomUtil.create('button', 'tmc-handle', content);
        handle.type = 'button';
        handle.title = 'ลากเพื่อปรับขนาด หรือแตะเพื่อย่อ–ขยายวง ' + number(data.id);
        handle.setAttribute('aria-label', handle.title);
        handle.setAttribute('data-html2canvas-ignore', 'true');
        handle.innerHTML = '<i aria-hidden="true">↔</i>';
        for (const event of ['mousedown', 'touchstart', 'dblclick']) {
            handle.addEventListener(event, e => e.stopPropagation());
        }
        handle.onkeydown = handle.onkeypress = e => {
            if (e.key === 'Enter' || e.key === ' ') e.stopPropagation();
        };
        handle.onclick = e => {
            e.stopPropagation();
            if (!study.busy) openSizing(data);
        };
        handle.onpointerdown = event => {
            if (!event.isPrimary || event.button !== 0 || study.busy) return;
            event.stopPropagation();
            // Flush the previous interaction before a resize can change the
            // snapshot. Pointer release commits the entire drag as one edit.
            if (historyTimer !== null) recordHistory();
            const record = records.get(data.id);
            const rect = content.getBoundingClientRect();
            const x = rect.left + data.size / 2, y = rect.top + data.size * 252 / 452;
            const distance = e => Math.hypot(e.clientX - x, e.clientY - y);
            const first = distance(event), size = data.size, offset = data.offset;
            handle.setPointerCapture(event.pointerId);
            openSizing(data);
            handle.onpointermove = e => {
                if (e.pointerId !== event.pointerId) return;
                const delta = distance(e) - first;
                const value = Math.min(720, Math.max(120, Math.round((size + 2 * delta) / 10) * 10));
                applySize(record, value, offset);
                sizeControl.value = value;
                getEl('tmc-scale-value').textContent = value + ' px';
            };
            handle.onlostpointercapture = e => {
                if (e.pointerId !== event.pointerId) return;
                handle.onpointermove = handle.onlostpointercapture = null;
                if (records.get(data.id) === record) commitSize();
            };
        };
    }

    function bubbleIcon(data) {
        const size = data.size;
        const content = L.DomUtil.create('div', 'tmc-art');
        content.innerHTML = diagram(data);
        resizeHandle(data, content);
        return L.divIcon({ className: data.layoutLocked ? 'tmc-bubble tmc-locked' : 'tmc-bubble', html: content,
            iconSize: [size, size * 478 / 452], iconAnchor: iconAnchor(data) });
    }

    function keepClear(data, offset) {
        const length = Math.hypot(...offset);
        if (!length) return [data.size / 2 + 52, 0];
        const factor = Math.max(1, (data.size / 2 + 52) / length);
        return offset.map(v => Math.round(v * factor));
    }

    function add(data) {
        data.offset = keepClear(data, data.offset);
        const target = L.marker(data.point, {
            pane: 'shadowPane', interactive: false, keyboard: false, zIndexOffset: -1000,
            icon: L.divIcon({ className: 'tmc-leader', iconSize: [0, 0], html: leader(data, data.offset) })
        }).addTo(layers);
        const bubble = L.marker(data.point, {
            pane: 'tmcPane', draggable: !data.layoutLocked, icon: bubbleIcon(data), title: 'แก้ไข ' + title(data), riseOnHover: true
        }).addTo(layers);
        const group = { data, target, bubble };
        records.set(data.id, group);
        function movedOffset() {
            const delta = map.latLngToLayerPoint(bubble.getLatLng()).subtract(map.latLngToLayerPoint(data.point));
            return [data.offset[0] + delta.x, data.offset[1] + delta.y];
        }
        bubble.on('dragstart', endSizing);
        bubble.on('drag', () => {
            const offset = movedOffset(), snapped = snapOffset(data, offset);
            const icon = bubble.getElement(), anchor = iconAnchor(data);
            icon.style.marginLeft = (snapped[0] - offset[0] - anchor[0]) + 'px';
            icon.style.marginTop = (snapped[1] - offset[1] - anchor[1]) + 'px';
            target.getElement().innerHTML = leader(data, snapped);
        });
        bubble.on('dragend', () => {
            data.offset = keepClear(data, snapOffset(data, movedOffset()));
            guides.forEach(line => { line.hidden = true; });
            data.positionLocked = true;
            // Replacing the icon here resets Leaflet's drag flag and opens the editor on drop.
            const anchor = iconAnchor(data);
            bubble.options.icon.options.iconAnchor = anchor;
            const icon = bubble.getElement();
            icon.style.marginLeft = -anchor[0] + 'px';
            icon.style.marginTop = -anchor[1] + 'px';
            bubble.setLatLng(data.point);
            target.options.icon.options.html = leader(data, data.offset);
            target.getElement().innerHTML = target.options.icon.options.html;
            recordHistory();
            autosaveNow();
        });
        bubble.on('click', event => {
            endSizing();
            if (!alignPanel.hidden) return selectCircle(data.id);
            if (!placement && !quickPinActive && !activeDrawHandler && !isAddingText &&
                !routingActive() && exportPanel.classList.contains('hidden')) {
                const target = movementTarget(event.originalEvent, data);
                edit(data);
                if (target) focusMovement(...target);
            }
        });
    }

    function remove(id) {
        const record = records.get(id);
        if (!record) return;
        layers.removeLayer(record.target);
        layers.removeLayer(record.bubble);
        records.delete(id);
    }

    // Table exchange uses stable arm IDs, independent of the drawing rotation.
    const header = ['id', 'name', 'lat', 'lng', 'from', 'to', ...countKeys, 'geometry', 'missing',
        'bearing', 'lanes', 'rotation', 'style', 'size', 'period', 'extra', 'excluded'];
    const feedback = getEl('tmc-feedback');
    const source = getEl('tmc-source');
    function tableRows() {
        const result = [header];
        for (const { data: d } of records.values()) {
            for (const i of arms(d)) {
                for (const { to, index } of destinations(d, i)) {
                    result.push([d.id, d.name, d.point.lat, d.point.lng, codes[i], codes[to],
                        ...countKeys.map(key => d.counts[index][key] ?? ''), d.geometry, codes[d.missing] ?? '',
                        d.geometry === 'segment' ? '' : d.angles[i] ?? '', visibleLanes(d, i).join(' '), d.angle, d.style, d.size, d.period, d.extra,
                        Number(isExcluded(d, index))]);
                }
            }
        }
        return result;
    }
    // Compare canonical values, so a numeric zero is distinct from a blank
    // and a repeated diagram setting is counted once, not once per movement.
    function tableSetting(d, key, leg) {
        if (!d) return;
        if (key === 'lat' || key === 'lng') return d.point[key];
        if (key === 'rotation') return d.angle;
        if (key === 'missing') return codes[d.missing];
        if (key === 'bearing') return d.angles[leg];
        if (key === 'lanes') return d.lanes[leg].join(' ');
        return d[key];
    }
    function readTable(text, clearBlanks) {
        const first = text.split(/\r?\n/, 1)[0];
        const [columns, ...rows] = parseCsv(text, first.includes('\t') ? '\t' : first.includes(';') ? ';' : ',');
        const names = columns?.map(c => c.trim().toLowerCase()) ?? [];
        const has = k => names.includes(k.toLowerCase());
        if (!rows.length || !['id', 'from', 'to'].every(has) || !(countKeys.some(has) || has('excluded')) ||
            names.length !== new Set(names).size || names.some(k => !header.some(h => h.toLowerCase() === k))) {
            throw Error('ตรวจหัวตารางตามแม่แบบ ต้องมี id, from, to และคอลัมน์ปริมาณหรือ excluded อย่างน้อยหนึ่งคอลัมน์');
        }
        if (rows.length > 18000) throw Error('นำเข้าได้สูงสุด 18,000 แถวต่อครั้ง');
        const pending = new Map(), seen = new Set(), settings = new Map();
        const changes = [], affected = new Set(), totals = { add: 0, change: 0, clear: 0, keep: 0 };
        function compare(id, direction, key, before, after, blank) {
            if (before == null || before === '') before = null;
            if (after == null || after === '') after = null;
            if (before === after && (!blank || before == null || clearBlanks)) return;
            const kind = before === after ? 'keep' : before == null ? 'add' : after == null ? 'clear' : 'change';
            changes.push({ id, direction, key, before, after, kind });
            totals[kind]++;
            if (kind !== 'keep') affected.add(id);
        }
        rows.forEach((row, r) => {
            const fail = message => { throw Error('แถว ' + (r + 2) + ' · ' + message); };
            if (row.length !== names.length) fail('จำนวนคอลัมน์ไม่ตรงกับหัวตาราง');
            const get = k => (row[names.indexOf(k.toLowerCase())] ?? '').trim();
            const id = Number(get('id'));
            if (!/^\d+$/.test(get('id')) || id < 1 || id > 999999) fail('id ต้องเป็นเลข 1–999999');
            const from = codes.indexOf(get('from').toUpperCase()), to = codes.indexOf(get('to').toUpperCase());
            if (from < 0 || to < 0) fail('ระบุขา N E S W A หรือ B');
            const key = [id, from, to].join('/');
            if (seen.has(key)) fail('ทิศทางซ้ำ ' + key);
            seen.add(key);
            const previous = records.get(id)?.data;
            const config = (k, fallback, scope = id) => {
                if (!has(k)) return fallback;
                const token = scope + '/' + k;
                const value = get(k);
                if (settings.has(token) && settings.get(token) !== value) fail(k + ' ไม่ตรงกับแถวก่อนหน้า');
                settings.set(token, value);
                return value === '' && !clearBlanks ? fallback : value;
            };
            if (!pending.has(id)) {
                const point = previous?.point ?? {};
                const lat = get('lat') || point.lat, lng = get('lng') || point.lng;
                if (lat == null || lng == null || !parseLatLng(lat + ',' + lng)) fail('ตรวจพิกัด lat, lng ของแยก');
                const row = normalize({ ...previous, id, point: { lat: +lat, lng: +lng } });
                if (row.pinId && !L.latLng(point).equals(row.point)) delete row.pinId;
                pending.set(id, row);
            }
            const d = pending.get(id);
            for (const k of ['lat', 'lng']) config(k);
            d.name = config('name', d.name);
            if (get('name')) d.name = d.name.replace(/^'(?=[=+\-@])/, '');
            if (d.name.length > 48) fail('ชื่อเกิน 48 ตัวอักษร');
            for (const [k, options] of Object.entries({ geometry: Object.keys(bearings), style: ['single', 'double'],
                period: Object.keys(periods), extra: Object.keys(extras) })) {
                d[k] = config(k, d[k]) || d[k];
                if (!options.includes(d[k])) fail('ตรวจ ' + k);
            }
            const missing = config('missing', codes[d.missing] || '');
            if (missing && (d.geometry !== 'standard' || !codes.slice(0, 4).includes(missing))) fail('ตรวจด้านที่ขาด');
            d.missing = codes.indexOf(missing);
            if (![from, to].every(i => arms(d).includes(i))) fail('ไม่มีขานี้ในรูปทางแยก');
            if (!destinations(d, from).some(move => move.to === to)) fail('ช่วงถนนมีเฉพาะรถทางตรง N ไป S หรือ S ไป N');
            d.angle = Number(config('rotation', d.angle));
            d.size = Number(config('size', d.size) || d.size);
            if (previous?.layoutLocked && d.size !== previous.size) fail('ปลดล็อกวง ' + number(id) + ' ก่อนเปลี่ยนขนาด');
            if (!Number.isInteger(d.angle) || Math.abs(d.angle) > angleLimit(d.geometry) || !Number.isInteger(d.size) || d.size < 120 || d.size > 720) fail('ตรวจมุมหรือขนาด');
            const scope = id + '/' + from;
            const degrees = config('bearing', null, scope);
            if (degrees != null) {
                d.angles[from] = degrees === '' ? null : +degrees;
                if (degrees !== '' && (!Number.isInteger(+degrees) || +degrees < 0 || +degrees >= 360)) fail('มุมขา 0–359°');
                if (d.geometry === 'segment' && degrees !== '' && +degrees !== bearings.segment[from]) fail('ช่วงถนนใช้มุมขา 0° และ 180° ปรับแนวถนนด้วย rotation');
            }
            const lane = config('lanes', null, scope);
            if (lane != null) {
                d.lanes[from] = lane ? lane.split(/\s+/) : [];
                if (d.lanes[from].length > 6 || d.lanes[from].some(k => !Object.hasOwn(laneTypes, k))) fail('ตรวจทิศทางช่องจราจร');
                if (d.geometry === 'segment' && d.lanes[from].some(k => k !== 'S')) fail('ช่วงถนนใช้ช่องจราจรตรง (S) เท่านั้น');
            }
            const index = slot(from, to);
            if (has('excluded')) {
                const raw = get('excluded'), old = isExcluded(d, index);
                if (raw !== '' && raw !== '0' && raw !== '1') fail('excluded ต้องเป็น 0, 1 หรือเว้นว่าง');
                if (raw || clearBlanks) setExcluded(d, index, raw === '1');
                const label = flag => flag ? 'ไม่มี/ห้าม' : 'นับปกติ';
                if (raw || old) compare(id, codes[from] + ' → ' + codes[to], 'excluded',
                    label(old), label(isExcluded(d, index)), !raw);
            }
            const values = d.counts[index] ??= {};
            for (const k of countKeys.filter(has)) {
                const raw = get(k), old = values[k];
                if (!raw) {
                    if (clearBlanks) delete values[k];
                } else if (/^(?:\d{1,6}|\d{1,3},\d{3})$/.test(raw)) values[k] = Number(raw.replace(',', ''));
                else fail(k + ' ต้องเป็นจำนวนเต็ม 0–999999 หรือช่องว่าง');
                compare(id, codes[from] + ' → ' + codes[to], k, old, values[k], !raw);
            }
        });
        for (const d of pending.values()) {
            if (!validAngles(d)) throw Error('แยก ' + d.id + ' มีมุมห่างกันน้อยกว่า 30°');
            const present = new Set(visibleCounts(d).flatMap(v => Object.keys(v ?? {})));
            if (!present.size) throw Error('ไม่มีปริมาณรถที่แยก ' + d.id);
            if (!records.has(d.id)) {
                const any = prefix => [...present].some(key => key.startsWith(prefix));
                if (!settings.get(d.id + '/period')) d.period = any('pm') ? (any('am') ? 'both' : 'pm') : 'am';
                if (!settings.get(d.id + '/extra') && !present.has('am') && !present.has('pm')) {
                    d.extra = any('amproject') || any('pmproject') ? 'project' : 'construction';
                }
            }
            if (!visibleCounts(d).some(value => value && labelLines(d, value))) {
                throw Error('วง ' + d.id + ' ไม่มีข้อมูลในช่วงเวลาหรือชุดรถที่เลือก ตรวจ period และ extra');
            }
        }
        for (const [token, raw] of settings) {
            const parts = token.split('/'), key = parts.pop(), id = Number(parts[0]);
            const leg = parts.length === 2 ? Number(parts[1]) : null;
            if (!raw && !['name', 'missing', 'bearing', 'lanes', 'rotation'].includes(key)) continue;
            compare(id, codes[leg], key, tableSetting(records.get(id)?.data, key, leg),
                tableSetting(pending.get(id), key, leg), !raw);
        }
        const added = [...affected].filter(id => !records.has(id)).length;
        return { pending, changes, affected, added, totals };
    }

    const importReview = getEl('tmc-import-review');
    const settingLabels = { name: 'ชื่อจุด', lat: 'ละติจูด', lng: 'ลองจิจูด', geometry: 'รูปถนน',
        missing: 'ขาที่ขาด', bearing: 'มุมขา', lanes: 'ช่องจราจร', rotation: 'มุมหมุน', style: 'แนวถนน',
        size: 'ขนาดวง', period: 'ช่วงเวลา', extra: 'ปริมาณต่อท้าย', excluded: 'สถานะทิศทาง' };
    const changeLabels = { add: 'เพิ่ม', change: 'เปลี่ยน', clear: 'ล้าง', keep: 'คงเดิม' };
    function fieldLabel(key) {
        if (settingLabels[key]) return settingLabels[key];
        const time = periods[key.slice(0, 2)];
        if (key.length === 2) return time;
        return [time, key.includes('project') ? extras.project : extras.construction, key.endsWith('In') ? '+เข้า' : '+ออก'].join(' ');
    }

    function restrictedVolumes(data, displayedOnly = false) {
        if (!data.excluded?.length) return [];
        const columns = displayedOnly ? times(data).flatMap(time => keys(time, data.extra)) : countKeys;
        const conflicts = [];
        for (const from of arms(data)) for (const { to, index } of destinations(data, from)) {
            if (!isExcluded(data, index)) continue;
            for (const key of columns) {
                const value = data.counts[index]?.[key];
                if (!(value > 0)) continue;
                const detail = codes[from] + ' → ' + codes[to] + ' · ' + fieldLabel(key) + ' ' + value + ' คัน/ชม.';
                conflicts.push({ from, to, key, value, detail });
            }
        }
        return conflicts;
    }

    function reviewTable(text, scenario) {
        const list = getEl('tmc-import-list'), body = list.querySelector('tbody');
        const summary = getEl('tmc-import-summary'), error = getEl('tmc-import-error');
        const clear = getEl('tmc-import-clear'), apply = getEl('tmc-import-apply');
        const prev = getEl('tmc-import-prev'), next = getEl('tmc-import-next');
        const pageSize = 40;
        let plan, page;
        // Keep the DOM small even for a complete 18,000-row workbook.
        function renderPage() {
            const changes = plan?.changes ?? [];
            const pages = Math.ceil(changes.length / pageSize);
            getEl('tmc-import-pages').hidden = pages <= 1;
            getEl('tmc-import-page').textContent = (page + 1) + ' / ' + pages;
            prev.disabled = page === 0;
            next.disabled = page + 1 >= pages;
            list.hidden = !changes.length;
            body.replaceChildren();
            for (const { id, direction, key, before, after, kind } of changes.slice(page * pageSize, (page + 1) * pageSize)) {
                const row = body.insertRow();
                row.dataset.kind = kind;
                const name = L.DomUtil.create('th', '', row);
                name.scope = 'row';
                const caption = records.get(id)?.data.name || plan.pending.get(id).name;
                name.textContent = [number(id), caption, records.has(id) ? '' : 'จุดใหม่'].filter(Boolean).join(' · ');
                if (direction) L.DomUtil.create('small', '', name).textContent = direction;
                const field = row.insertCell();
                field.textContent = fieldLabel(key);
                field.title = key;
                row.insertCell().textContent = before ?? 'ว่าง';
                const result = row.insertCell();
                result.textContent = after ?? 'ว่าง';
                L.DomUtil.create('small', '', result).textContent = changeLabels[kind];
            }
            list.scrollTop = 0;
        }
        function refresh() {
            page = 0;
            plan = null;
            error.textContent = summary.textContent = '';
            try {
                plan = readTable(text, clear.checked);
                const { affected, added, totals } = plan;
                summary.textContent = !plan.changes.length ? 'ข้อมูลตรงกันทุกช่อง' :
                    'จุดใหม่ ' + added + ' · อัปเดต ' + (affected.size - added) + ' จุด · รวม ' + (totals.add + totals.change + totals.clear) + ' ช่อง';
                for (const [key, label] of Object.entries(changeLabels)) {
                    if (totals[key]) L.DomUtil.create('span', '', summary).textContent = label + ' ' + totals[key];
                }
                const conflicts = [...plan.pending.values()].reduce((sum, d) => sum + restrictedVolumes(d).length, 0);
                if (conflicts) L.DomUtil.create('span', '', summary).textContent =
                    'มีปริมาณในทิศห้าม ' + conflicts + ' ช่อง · เก็บค่าไว้แต่ไม่นับ';
            } catch (err) {
                // A layout change can require clearing an old bearing or missing arm.
                // Ordinary invalid files still report the row directly in the panel.
                if (!importReview.open) {
                    try { readTable(text, true); } catch { throw err; }
                }
                error.textContent = err.message;
            }
            apply.disabled = !plan?.affected.size;
            renderPage();
        }
        getEl('tmc-import-case').textContent = 'สถานการณ์ · ' + scenario;
        getEl('tmc-import-keep').checked = true;
        refresh();
        prev.onclick = () => { page--; renderPage(); };
        next.onclick = () => { page++; renderPage(); };
        importReview.onchange = refresh;
        importReview.returnValue = 'cancel';
        importReview.showModal();
        return new Promise(resolve => {
            importReview.addEventListener('close', () => {
                prev.onclick = next.onclick = importReview.onchange = null;
                body.replaceChildren();
                resolve(importReview.returnValue === 'apply' && !apply.disabled ? plan : null);
            }, { once: true });
        });
    }

    // A file reader may finish after the user switches scenarios or pastes
    // a different table. Only the current request may publish its result.
    let tableRevision = 0;
    function resetTable() {
        tableRevision++;
        source.value = feedback.textContent = '';
        if (importReview.open) importReview.close('cancel');
    }
    source.oninput = () => { tableRevision++; feedback.textContent = ''; };
    async function tableAction(action) {
        const revision = ++tableRevision;
        const current = () => revision === tableRevision;
        feedback.textContent = 'กำลังเตรียมตาราง…';
        feedback.classList.remove('invalid');
        try {
            const message = await action(current);
            if (current()) feedback.textContent = message;
        } catch (err) {
            if (!current()) return;
            feedback.classList.add('invalid');
            feedback.textContent = err.message;
        }
    }
    async function workbook() {
        if (!window.ExcelJS) await loadScript('https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js');
        return new ExcelJS.Workbook();
    }
    getEl('tmc-xlsx').onclick = () => tableAction(async () => {
        const book = await workbook();
        const sheet = book.addWorksheet('TMC', { views: [{ state: 'frozen', xSplit: 2, ySplit: 1 }] });
        sheet.addRows(tableRows());
        sheet.columns.forEach((col, i) => { col.width = i === 1 ? 30 : Math.max(13, header[i].length + 4); });
        sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
        sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF164E81' } };
        sheet.autoFilter = 'A1:Z1';
        const help = book.addWorksheet('วิธีกรอก');
        help.columns = [{ width: 28 }, { width: 95 }];
        help.addRows([
            ['TMC', 'กรอกในแผ่นงานแรก หนึ่งแถวต่อคู่ขาเข้าและขาออก ใช้เลขวงเดียวกันสำหรับแยกเดียวกัน'],
            ['id, name, lat, lng', 'เลขวง ชื่อ ละติจูด ลองจิจูด ข้อมูลแยกเดียวกันต้องตรงกันทุกแถว'],
            ['from, to', 'ขาต้นทางและปลายทาง N E S W A B ขาเดียวกันคือกลับรถ'],
            ['excluded', '1 = ไม่มีทิศนี้หรือห้ามเลี้ยวทุกช่วงเวลา เก็บค่าไว้โดยไม่นับ / 0 = นับปกติ ช่องว่างคงสถานะเดิมหากไม่ได้เลือกล้างค่า'],
            ['am, pm', 'ปริมาณเช้าและเย็น คัน/ชม. 0 คือนับได้ศูนย์ ช่องว่างคงค่าเดิม เลือกล้างค่าได้ก่อนยืนยัน'],
            ['project / construction', 'ปริมาณรถโครงการหรือรถก่อสร้าง แยก In เข้า และ Out ออก'],
            ['geometry', 'standard, y, skew, five, six, round, uturn, segment'],
            ['segment', 'ช่วงถนน N ไป S หรือ S ไป N เท่านั้น ช่องตรง S ใช้ rotation เพื่อปรับแนวถนน'],
            ['missing', 'ขาที่ขาด N E S W สำหรับสามแยกมาตรฐานเท่านั้น'],
            ['bearing / lanes', 'มุมขาเข้า 0–359 ก่อนหมุนทั้งวง และทิศรายช่อง เช่น LS S R'],
            ['rotation / size', 'หมุนทั้งวง ±45° ช่วงถนนและจุดกลับรถ ±180° ขนาด 120 ถึง 720 พิกเซล'],
            ['style / period / extra', 'single หรือ double / am pm both / none project construction']
        ]);
        downloadBlob(new Blob([await book.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'TMC.xlsx');
        return 'ส่งออก Excel แล้ว';
    });
    getEl('tmc-csv').onclick = () => {
        const csv = tableRows().map(row => row.map(v => csvCell(typeof v === 'string' && /^\s*[=+\-@]/.test(v) ? "'" + v : v)).join(',')).join('\r\n');
        downloadBlob(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }), 'TMC.csv');
    };
    getEl('tmc-file').onchange = event => {
        const file = event.target.files[0];
        event.target.value = '';
        if (!file) return;
        source.value = '';
        tableAction(async current => {
            if (file.size > 5 * 1024 * 1024) throw Error('ไฟล์ใหญ่เกิน 5 MB');
            let text;
            if (/\.xlsx$/i.test(file.name)) {
                const book = await workbook();
                await book.xlsx.load(await file.arrayBuffer());
                const sheet = book.worksheets[0];
                // ExcelJS scans the rows to compute columnCount. Read it only once per sheet.
                const columns = sheet?.columnCount;
                if (!sheet || sheet.rowCount > 18001 || columns > 60) throw Error('ตรวจขนาดแผ่นงานแรก');
                const rows = [];
                sheet.eachRow(row => {
                    const cells = [];
                    for (let i = 1; i <= columns; i++) {
                        const cell = row.getCell(i);
                        if (cell.formula && cell.result == null) throw Error('บันทึกผลสูตรก่อนนำเข้า ' + cell.address);
                        cells.push(csvCell(cell.formula ? cell.result : cell.text));
                    }
                    rows.push(cells.join(','));
                });
                text = rows.join('\n');
            } else text = await readTableText(file);
            if (current()) source.value = text;
            return 'อ่านไฟล์แล้ว กดตรวจตารางก่อนนำเข้า';
        });
    };
    getEl('tmc-import').onclick = () => tableAction(async current => {
        const text = source.value, scenario = getEl('case-select').value;
        const plan = await reviewTable(text, scenario);
        if (!plan) return 'ยกเลิกแล้ว';
        if (!current() || scenario !== getEl('case-select').value || text !== source.value) {
            throw Error('สถานการณ์หรือตารางเปลี่ยนไป กรุณาตรวจอีกครั้ง');
        }
        const { pending, affected, added } = plan;
        const merged = new Map([...records].map(([id, record]) => [id, record.data]));
        for (const id of affected) merged.set(id, pending.get(id));
        recordHistory();
        tmc.restore([...merged.values()], links);
        hiddenLayers.delete('tmc');
        updateLegend();
        recordHistory();
        autosaveNow();
        return 'นำเข้าแล้ว ' + affected.size + ' จุด · จุดใหม่ ' + added + ' · อัปเดต ' + (affected.size - added);
    });
    function showBubbles() {
        closeSurveyTools();
        if (hiddenLayers.delete('tmc')) { updateLegend(); recordHistory(); }
    }

    // Fit the actual icons, including their pixel offsets. A pure geographic
    // fit can leave a 320 px diagram completely outside a phone viewport.
    function focusBubbles(rows, single = false) {
        if (!rows.length) return;
        const view = map.getSize();
        const top = getEl('map-header').getBoundingClientRect().bottom + 10;
        const bottom = getEl('map-dock').getBoundingClientRect().top || view.y;
        const width = view.x - 20, height = bottom - top - 12;
        let zoom = single ? map.getZoom() : map.getBoundsZoom(L.latLngBounds(rows.map(d => d.point)), false, [40, view.y - height + 32]);
        zoom = Math.max(map.getMinZoom(), Math.min(18, zoom));
        let bounds;
        for (; ; zoom--) {
            bounds = L.bounds([]);
            for (const row of rows) {
                const anchor = map.project(row.point, zoom);
                const center = anchor.add(row.offset), w = row.size;
                bounds.extend(anchor.subtract([14, 14])).extend(anchor.add([14, 14]));
                bounds.extend(center.subtract([w / 2, w * 252 / 452])).extend(center.add([w / 2, w / 2]));
            }
            const size = bounds.getSize();
            if (single || size.x <= width && size.y <= height || zoom <= map.getMinZoom()) break;
            // Pixel offsets are independent of zoom. Skip fruitless zooming
            // when the target area is already small compared with a bubble.
            const points = L.bounds(rows.map(d => map.project(d.point, zoom))).getSize();
            if (Math.max(points.x, points.y) < 60) break;
        }
        const clipped = bounds.getSize().x > width || bounds.getSize().y > height;
        const center = single && clipped ? map.project(rows[0].point, zoom).add(rows[0].offset) : bounds.getCenter();
        map.setView(map.unproject(center.add([0, (view.y - bottom - top) / 2]), zoom), zoom, { animate: false });
        if (clipped) showToast('วงใหญ่กว่าพื้นที่แสดงผล · ใช้ “จัดให้พอดี” เพื่อย่อและจัดตำแหน่ง');
    }
    getEl('tmc-fit').onclick = () => {
        showBubbles();
        focusBubbles(tmc.serialize());
    };
    getEl('tmc-size-all').onclick = () => {
        showBubbles();
        openSizing();
    };
    getEl('tmc-pack').onclick = () => {
        showBubbles();
        const rows = tmc.serialize();
        const size = map.getSize();
        const inset = Math.min(95, size.x / 4);
        map.fitBounds(L.latLngBounds(rows.map(d => d.point)), {
            paddingTopLeft: [inset, Math.min(155, size.y / 3)],
            paddingBottomRight: [inset, Math.min(175, size.y / 3)],
            maxZoom: rows.length === 1 ? map.getZoom() : 18, animate: false
        });
        arrangeSurvey(false, true);
    };

    // Each applicable movement needs a count. Explicitly excluded movements
    // require no placeholder zero, and never contribute to either endpoint.
    let links = [];
    const endpoint = ([id, i]) => {
        const d = records.get(id)?.data;
        return d && arms(d).includes(i) ? number(id) + ' · ' + title(d) + ' / ' + armName(d, i) : null;
    };
    // Incoming counts start at this leg. Outgoing counts end here, so
    // transpose the same set of applicable movements, including U-turns.
    function legTotals(data, leg, outgoing, time) {
        let sum = 0, filled = 0;
        const missing = [];
        for (const { to: other } of destinations(data, leg)) {
            const [from, to] = outgoing ? [other, leg] : [leg, other];
            const index = slot(from, to);
            if (isExcluded(data, index)) continue;
            const value = data.counts[index][time];
            if (value == null) missing.push({ from, to, time });
            else { sum += value; filled++; }
        }
        return { sum, filled, missing };
    }
    function missingBase(data) {
        return arms(data).flatMap(leg => times(data).flatMap(time => legTotals(data, leg, false, time).missing));
    }
    function balance(pair, time) {
        const read = ([id, leg], outgoing) => {
            const data = records.get(id)?.data;
            if (!data || !arms(data).includes(leg)) return { reason: 'ไม่พบขา' };
            const { sum, filled, missing } = legTotals(data, leg, outgoing, time);
            if (missing.length) return { reason: 'ข้อมูลไม่ครบ' };
            return filled ? { value: sum } : { reason: 'ไม่มีทิศที่นับ' };
        };
        const out = read(pair.out, true), input = read(pair.in, false);
        const left = out.value, right = input.value;
        const reason = [...new Set([out.reason, input.reason].filter(Boolean))].join(' · ');
        const diff = reason ? null : right - left;
        const state = reason ? 'unknown' : Math.abs(diff) > pair.limit ? 'excess' : 'ok';
        const status = reason || (state === 'excess' ? 'เกินเกณฑ์' : 'ในเกณฑ์');
        const arrow = (left ?? '–') + ' → ' + (right ?? '–');
        const delta = diff == null ? '' : (diff > 0 ? '+' : '') + diff;
        const text = reason ? reason + ' (' + arrow + ')' : arrow + ' · ต่าง ' + delta + ' · ' + status;
        return { left, right, diff, delta, state, status, text };
    }
    function refreshBalance() {
        const options = [...records.values()].flatMap(({ data }) => arms(data).map(i => [data.id, i]));
        for (const side of ['out', 'in']) {
            const select = getEl('balance-' + side);
            const previous = select.value;
            select.replaceChildren(...options.map(key => new Option(endpoint(key), key.join(','))));
            if (options.some(key => key.join(',') === previous)) select.value = previous;
            else if (side === 'in') select.selectedIndex = options.findIndex(key => key[0] !== options[0][0]);
        }
        getEl('balance-error').textContent = '';
        getEl('balance-map').disabled = !links.length;
        getEl('tmc-audit-xlsx').disabled = !records.size && !links.length;
        getEl('tmc-audit-status').textContent = '';
        const container = getEl('balance-results');
        container.replaceChildren();
        for (const pair of links) {
            const row = L.DomUtil.create('article', '', container);
            const a = endpoint(pair.out), b = endpoint(pair.in);
            L.DomUtil.create('b', '', row).textContent = (a || 'ขาออกหายไป') + ' → ' + (b || 'ขาเข้าหายไป');
            for (const time of ['am', 'pm']) {
                const { state, text } = balance(pair, time);
                L.DomUtil.create('p', state, row).textContent = periods[time] + ' · ' + text;
            }
            row.append('เกณฑ์ ' + pair.limit + ' คัน/ชม. ');
            const button = L.DomUtil.create('button', '', row);
            button.textContent = 'ลบคู่';
            button.onclick = () => { links = links.filter(p => p !== pair); refreshBalance(); recordHistory(); };
        }
    }
    getEl('balance-add').onclick = () => {
        const key = side => getEl('balance-' + side).value.split(',').map(Number);
        const out = key('out'), input = key('in'), limit = getEl('balance-limit').valueAsNumber;
        if (!endpoint(out) || !endpoint(input) || out[0] === input[0] || !Number.isSafeInteger(limit) || limit < 0) {
            getEl('balance-error').textContent = 'เลือกคนละทางแยกและระบุเกณฑ์เป็นจำนวนเต็มตั้งแต่ศูนย์';
            return;
        }
        links = links.filter(p => String(p.out) !== String(out) || String(p.in) !== String(input));
        links.push({ out, in: input, limit });
        refreshBalance();
        recordHistory();
    };

    // This is a temporary inspection layer. Keep pairs explicit, including
    // their direction and arm IDs. Never infer links from junction proximity.
    const balanceBar = getEl('balance-bar'), balanceTime = getEl('balance-time');
    const balanceLayers = L.layerGroup();
    let balanceView = null;
    const armCode = ([id, leg]) => number(id) + '/' + (codes[leg] || '?');
    function drawBalances() {
        if (!balanceView) return;
        balanceLayers.clearLayers();
        const totals = { ok: 0, excess: 0, unknown: 0 };
        const colors = { ok: '#116b58', excess: '#af291f', unknown: '#775014' };
        const points = new Map();
        for (const pair of links) for (const [id] of [pair.out, pair.in]) {
            const data = records.get(id)?.data;
            if (data) points.set(id, data.point);
        }
        const occupied = Array.from(points.values(), point => ({
            point: map.latLngToLayerPoint(point), dx: 89, dy: 42
        }));
        const attempts = Math.ceil(map.getSize().y / 55) * 2;
        let crowded = false;
        for (const pair of links) {
            const result = balance(pair, balanceTime.value);
            totals[result.state]++;
            const [a, b] = [pair.out, pair.in].map(([id]) => points.get(id));
            if (!a || !b) continue;
            const color = colors[result.state];
            const mid = map.latLngToLayerPoint(a).add(map.latLngToLayerPoint(b)).divideBy(2);
            // Offset labels for reverse or coincident pairs without moving the anchors.
            const center = mid.clone();
            const startY = map.layerPointToContainerPoint(mid).y;
            for (let n = 0; n <= attempts; n++) {
                center.y = mid.y + (n % 2 ? -1 : 1) * Math.ceil(n / 2) * 55;
                const y = startY + center.y - mid.y;
                if (y > 90 && y < map.getSize().y - 155 && !occupied.some(({ point, dx, dy }) =>
                    Math.abs(point.x - center.x) < dx && Math.abs(point.y - center.y) < dy)) break;
                if (n === attempts) { center.y = mid.y; crowded = true; }
            }
            occupied.push({ point: center, dx: 144, dy: 54 });
            const at = map.layerPointToLatLng(center);
            L.polyline([a, at, b], { color, weight: 4, interactive: false, dashArray: result.state === 'unknown' ? '6 5' : null }).addTo(balanceLayers);
            const id = armCode(pair.out) + ' → ' + armCode(pair.in);
            const name = id + '<br>' + (result.delta ? result.delta + ' · ' : '') + result.status;
            const icon = L.divIcon({ className: 'balance-link ' + result.state, html: name, iconSize: [140, 49] });
            const marker = L.marker(at, { icon, pane: 'tmcPane', title: id + ' · ' + result.text, riseOnHover: true }).addTo(balanceLayers);
            const detail = document.createElement('div');
            detail.textContent = (endpoint(pair.out) || armCode(pair.out)) + ' → ' + (endpoint(pair.in) || armCode(pair.in)) +
                ' · ' + periods[balanceTime.value] + ' · ' + result.text + ' · เกณฑ์ ' + pair.limit + ' คัน/ชม.';
            marker.bindPopup(detail);
        }
        for (const [id, point] of points) {
            const icon = L.divIcon({ className: 'balance-point', iconSize: [30, 30], html: number(id) });
            L.marker(point, { icon, pane: 'tmcPane', interactive: false, keyboard: false }).addTo(balanceLayers);
        }
        getEl('balance-summary').textContent = 'ในเกณฑ์ ' + totals.ok + ' · เกิน ' + totals.excess +
            ' · ตรวจไม่ได้ ' + totals.unknown + (crowded ? ' · ซูมเพื่อแยกป้าย' : '');
    }
    function closeBalances() {
        if (!balanceView) return;
        map.off('zoomend', drawBalances);
        balanceLayers.remove().clearLayers();
        balanceBar.hidden = true;
        map.getContainer().classList.remove('balance-view');
        map.setView(balanceView.center, balanceView.zoom, { animate: false, reset: true });
        balanceView = null;
    }
    getEl('balance-map').onclick = () => {
        const points = links.flatMap(pair => [pair.out, pair.in].map(([id]) => records.get(id)?.data.point)).filter(Boolean);
        if (!points.length) {
            getEl('balance-error').textContent = 'ไม่พบทางแยกของคู่ที่กำหนด';
            return;
        }
        closeSurveyTools();
        activePin?.closePopup();
        endSizing();
        endAlign();
        autosaveNow();
        balanceView = { center: map.getCenter(), zoom: map.getZoom() };
        map.getContainer().classList.add('balance-view');
        balanceBar.hidden = false;
        balanceLayers.addTo(map);
        map.fitBounds(L.latLngBounds(points), { paddingTopLeft: [80, 105], paddingBottomRight: [80, 185],
            maxZoom: 18, animate: false });
        drawBalances();
        map.on('zoomend', drawBalances);
        balanceTime.focus({ preventScroll: true });
    };
    balanceTime.onchange = drawBalances;
    getEl('balance-close').onclick = closeBalances;
    controlsContainer.addEventListener('click', closeBalances, true);
    document.addEventListener('keydown', event => { if (event.key === 'Escape') closeBalances(); });

    // The audit covers the selected scenario, including points off the map.
    // Preserve numeric cells for spreadsheet filters. User names are plain
    // string cell values, never formula objects or HTML.
    function auditRows(scenario) {
        const issues = [], pairs = [], excluded = [];
        for (const { data } of records.values()) {
            const point = [scenario, data.id, title(data)];
            for (const { from, to, time } of missingBase(data)) {
                issues.push([...point, 'ยังไม่ได้กรอก', codes[from], codes[to], periods[time], 'ปริมาณฐาน', null, 'กรอกค่าที่นับได้ รวมถึงศูนย์']);
            }
            for (const { from, to, key, value } of restrictedVolumes(data)) {
                issues.push([...point, 'มีปริมาณในทิศห้าม', codes[from], codes[to], periods[key.slice(0, 2)],
                    key.length === 2 ? 'ปริมาณฐาน' : fieldLabel(key).split(' ').slice(1).join(' '), value, 'ตรวจสถานะทิศทางหรือแก้ปริมาณ ค่านี้ไม่รวมในยอด']);
            }
            for (const from of arms(data)) for (const { to, index } of destinations(data, from)) {
                if (isExcluded(data, index)) excluded.push([...point, codes[from], codes[to],
                    data.counts[index].am ?? null, data.counts[index].pm ?? null, 'ไม่มีหรือห้ามเลี้ยวทุกช่วงเวลา']);
            }
        }
        for (const pair of links) for (const time of ['am', 'pm']) {
            const result = balance(pair, time);
            const out = endpoint(pair.out) || armCode(pair.out), input = endpoint(pair.in) || armCode(pair.in);
            pairs.push([scenario, out, input, periods[time], result.left ?? null, result.right ?? null,
                result.diff, pair.limit, result.status]);
            if (result.state !== 'ok') issues.push([scenario, pair.out[0], out, 'สมดุล · ' + result.status,
                armCode(pair.out), armCode(pair.in), periods[time], 'ส่วนต่าง', result.diff,
                input + ' · ' + result.text + ' · เกณฑ์ ' + pair.limit + ' คัน/ชม.']);
        }
        return { issues, pairs, excluded };
    }
    function auditSheet(book, name, header, widths, rows) {
        const sheet = book.addWorksheet(name, { views: [{ state: 'frozen', xSplit: 1, ySplit: 1 }] });
        sheet.columns = header.map((title, i) => ({ header: title, width: widths[i] }));
        sheet.addRows(rows);
        sheet.autoFilter = { from: 'A1', to: { row: 1, column: header.length } };
        sheet.getRow(1).height = 26;
        sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
        sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF164E81' } };
        sheet.eachRow(row => {
            row.alignment = { vertical: 'middle', wrapText: true };
            if (row.number > 1) row.height = 42;
        });
    }
    getEl('tmc-audit-xlsx').onclick = async event => {
        const button = event.currentTarget, status = getEl('tmc-audit-status');
        const scenario = getEl('case-select').value;
        const { issues, pairs, excluded } = auditRows(scenario);
        button.disabled = true;
        status.textContent = 'กำลังสร้างรายการข้อสังเกต…';
        try {
            const book = await workbook();
            auditSheet(book, 'ข้อสังเกต', ['สถานการณ์', 'เลขวง', 'จุดสำรวจ', 'สถานะ', 'จาก', 'ไป', 'เวลา', 'ประเภท',
                'ค่า (คัน/ชม.)', 'รายละเอียด'], [22, 11, 32, 27, 12, 12, 12, 24, 18, 62], issues);
            auditSheet(book, 'สมดุล', ['สถานการณ์', 'ขาออกต้นทาง', 'ขาเข้าปลายทาง', 'เวลา', 'ออก (คัน/ชม.)', 'เข้า (คัน/ชม.)',
                'เข้า − ออก (คัน/ชม.)', 'เกณฑ์ (คัน/ชม.)', 'สถานะ'], [22, 35, 35, 12, 18, 18, 23, 19, 25], pairs);
            auditSheet(book, 'ทิศที่ไม่นับ', ['สถานการณ์', 'เลขวง', 'จุดสำรวจ', 'จาก', 'ไป', 'ฐานเช้า (คัน/ชม.)', 'ฐานเย็น (คัน/ชม.)',
                'สถานะ'], [22, 11, 32, 12, 12, 21, 21, 34], excluded);
            const bytes = await book.xlsx.writeBuffer();
            downloadBlob(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'TMC-audit.xlsx');
            status.textContent = 'ส่งออกแล้ว · ' + scenario + ' · ข้อสังเกต ' + issues.length + ' รายการ';
        } catch {
            status.textContent = 'สร้าง Excel ไม่สำเร็จ ตรวจการเชื่อมต่อแล้วลองใหม่';
        } finally { button.disabled = !records.size && !links.length; }
    };

    function refreshList() {
        refreshBalance();
        getEl('tmc-layout').hidden = !records.size;
        getEl('tmc-help').textContent = records.size
            ? 'ลากวงเพื่อย้าย · ลากปุ่มมุมขวาล่างเพื่อปรับขนาด · จัดให้พอดีจะย่อวงเมื่อพื้นที่ไม่พอ'
            : 'เลือกจุดบนแผนที่หรือหมุดสำรวจ จากนั้นเลือกรูปถนนและกรอกปริมาณรถ';
        const list = getEl('tmc-list');
        list.replaceChildren();
        for (const { data } of records.values()) {
            const row = L.DomUtil.create('div', 'tmc-item', list);
            const name = L.DomUtil.create('div', '', row);
            name.textContent = number(data.id) + ' · ' + title(data);
            L.DomUtil.create('small', '', name).textContent = [periods[data.period],
                extras[data.extra], data.style === 'double' ? 'เส้นคู่' : 'เส้นเดี่ยว', data.layoutLocked && 'ล็อกวง'].filter(Boolean).join(' · ');
            const conflicts = restrictedVolumes(data);
            if (conflicts.length) L.DomUtil.create('small', 'tmc-warning', name).textContent =
                'มีปริมาณในทิศห้าม ' + conflicts.length + ' ช่อง';
            const locate = L.DomUtil.create('button', '', row);
            locate.textContent = 'ไปที่';
            locate.onclick = () => {
                showBubbles();
                focusBubbles([data], true);
                openSizing(data);
            };
            const change = L.DomUtil.create('button', '', row);
            change.textContent = 'แก้ไข';
            change.onclick = () => edit(data);
        }
    }

    function saveChange(data, id) {
        const adding = data && !records.has(id);
        // Editing a missing count from the report changes the source data.
        // Keep temporary diagram positions and sizes confined to this preview.
        if (exportLayout) {
            exportLayout.rows = exportLayout.rows.flatMap(row => {
                if (row.id !== id) return [row];
                if (!data) return [];
                const { offset, badgeOffset, size, positionLocked, layoutLocked } = row;
                return [{ ...data, offset, badgeOffset, size, positionLocked, layoutLocked }];
            });
        }
        remove(id);
        if (!data) links = links.filter(pair => pair.out[0] !== id && pair.in[0] !== id);
        if (data) {
            hiddenLayers.delete('tmc');
            add(data);
        }
        refreshList();
        updateLegend();
        if (adding && (innerWidth < 760 || records.size > 1)) arrangeSurvey(false, false, id);
        recordHistory();
        autosaveNow();
    }

    function keyText(data) {
        const extra = extras[data.extra];
        return periods[data.period] + (extra ?
            ` · ${extra} <b style="color:${inColor.value}">+เข้า</b> <b style="color:${outColor.value}">+ออก</b>` : '');
    }

    function legend(contains) {
        if (!records.size || hiddenLayers.has('tmc')) return '';
        const keys = new Map();
        for (const { data } of records.values()) {
            if (!contains(data.point)) continue;
            const text = keyText(data);
            if (!keys.has(text)) keys.set(text, []);
            keys.get(text).push(number(data.id));
        }
        return Array.from(keys, ([text, ids]) => '<div>' + (keys.size > 1 ? ids.join(', ') + ' · ' : '') + text + '</div>').join('');
    }

    const totals = getEl('tmc-totals');
    function showTotals() {
        const count = missingBase(draft).length;
        const movements = arms(draft).flatMap(leg => destinations(draft, leg));
        const excluded = movements.filter(({ index }) => isExcluded(draft, index)).length;
        const status = count ? 'ขาด ' + count + ' ช่อง' : 'ครบทุกช่อง';
        getEl('tmc-total-status').textContent = excluded === movements.length ? 'ไม่มีทิศที่นับ' :
            status + (excluded ? ' · ไม่นับ ' + excluded + ' ทิศ' : '');
        const table = totals.querySelector('table');
        for (const body of [...table.tBodies]) body.remove();
        if (!totals.open) return;
        const periodsShown = times(draft);
        for (const leg of arms(draft)) {
            const body = table.createTBody();
            for (const time of periodsShown) {
                const row = body.insertRow();
                if (time === periodsShown[0]) {
                    const name = L.DomUtil.create('th', '', row);
                    name.scope = 'rowgroup';
                    name.rowSpan = periodsShown.length;
                    name.textContent = armName(draft, leg);
                }
                const period = L.DomUtil.create('th', '', row);
                period.scope = 'row';
                period.textContent = periods[time];
                for (const outgoing of [false, true]) {
                    const { sum, filled, missing } = legTotals(draft, leg, outgoing, time);
                    const cell = row.insertCell();
                    const value = filled ? sum.toLocaleString('en-US') : '–';
                    if (!missing.length) {
                        cell.textContent = filled ? value : 'ไม่มีทิศ';
                        continue;
                    }
                    const button = L.DomUtil.create('button', '', cell);
                    button.type = 'button';
                    button.textContent = value + ' ';
                    L.DomUtil.create('span', '', button).textContent = 'ขาด ' + missing.length;
                    const names = missing.map(({ from, to }) => armName(draft, outgoing ? from : to));
                    button.title = (outgoing ? 'ขาดข้อมูลจาก' : 'ขาดข้อมูลไป') + names.join(', ');
                    button.setAttribute('aria-label', [armName(draft, leg), periods[time], outgoing ? 'ขาออก' : 'ขาเข้า',
                        button.textContent, button.title, 'กรอกช่องแรก'].join(' '));
                    const { from, to } = missing[0];
                    button.onclick = () => focusMovement(from, to, time);
                }
            }
        }
    }
    totals.ontoggle = () => { if (totals.open) showTotals(); };

    function preview() {
        const inputs = [...getEl('tmc-inputs').querySelectorAll('input:enabled')];
        const invalid = inputs.find(input => !input.validity.valid);
        const cells = inputs.filter(input => !input.closest('.tmc-excluded'));
        for (const input of inputs) {
            input.classList.toggle('tmc-positive', !!input.closest('.tmc-excluded') &&
                input.validity.valid && Number(input.value.replace(',', '')) > 0);
        }
        const conflicts = restrictedVolumes(draft);
        const warning = getEl('tmc-conflict');
        warning.hidden = !conflicts.length;
        if (conflicts.length) {
            const first = conflicts[0];
            warning.textContent = 'มีปริมาณในทิศห้าม ' + conflicts.length + ' ช่อง · ' + first.detail + ' · แตะเพื่อตรวจ';
            warning.onclick = () => revealMovement(first.from, first.to, first.key);
        } else { warning.textContent = ''; warning.onclick = null; }
        getEl('tmc-error').textContent = invalid ?
            invalid.getAttribute('aria-label') + ' · ' + invalid.validationMessage : '';
        const filled = cells.filter(input => input.value.trim() && input.validity.valid).length;
        const progress = getEl('tmc-progress');
        progress.textContent = 'จาก' + armName(draft, activeLeg) + ' · ';
        L.DomUtil.create('span', '', progress).textContent = 'กรอกแล้ว ' + filled + '/' + cells.length + ' ช่อง';
        getEl('tmc-degrees').textContent = draft.angle + '°';
        getEl('tmc-pixels').textContent = draft.size + ' px';
        getEl('tmc-preview').innerHTML = diagram(draft, activeLeg);
        highlightMovement();
        showTotals();
        getEl('tmc-key').innerHTML = keyText(draft);
        const legs = arms(draft);
        const columns = radial(draft) && legs.length !== 4 ? Math.min(3, legs.length) : 4;
        getEl('tmc-directions').style.gridTemplateColumns = 'repeat(' + columns + ', minmax(0,1fr))';
        for (const [i, button] of Array.from(getEl('tmc-directions').children).entries()) {
            button.disabled = !legs.includes(i);
            button.hidden = button.disabled && (radial(draft) || i >= 4);
            button.textContent = button.disabled ? directions[i] || '' : armName(draft, i);
            button.setAttribute('aria-pressed', String(i === activeLeg));
        }
    }

    function drawLaneControls() {
        const segment = draft.geometry === 'segment';
        const lanes = visibleLanes(draft, activeLeg);
        const limit = angleLimit(draft.geometry);
        getEl('tmc-heading').textContent = (records.has(draft.id) ? 'แก้ไข' : 'เพิ่ม') +
            (segment ? 'ช่วงถนน' : 'ทางแยก') + ' · TMC ' + number(draft.id);
        getEl('tmc-delete').textContent = segment ? 'ลบช่วงถนน' : 'ลบทางแยก';
        getEl('tmc-angle').min = -limit;
        getEl('tmc-angle').max = limit;
        getEl('tmc-angle').value = draft.angle;
        getEl('arm-angle').disabled = getEl('arm-reset').hidden = segment;
        getEl('tmc-save').textContent = segment ? 'บันทึกช่วงถนน' : 'บันทึกทางแยก';
        getEl('arm-count').value = lanes.length;
        getEl('arm-angle').value = bearing(draft, activeLeg);
        const container = getEl('arm-lanes');
        container.replaceChildren();
        lanes.forEach((key, j) => {
            const label = L.DomUtil.create('label', '', container);
            label.textContent = 'ช่อง ' + (j + 1);
            const select = L.DomUtil.create('select', '', label);
            for (const [value, text] of Object.entries(laneTypes)) select.add(new Option(text, value));
            select.value = key;
            select.disabled = segment;
            select.onchange = () => { lanes[j] = select.value; preview(); };
        });
    }

    getEl('arm-count').oninput = e => {
        if (!e.target.validity.valid || !e.target.value) return;
        const lanes = draft.lanes[activeLeg];
        draft.lanes[activeLeg] = Array.from({ length: +e.target.value }, (_, i) => lanes[i] ?? 'S');
        drawLaneControls();
        preview();
    };
    getEl('arm-angle').onchange = e => {
        if (!e.target.validity.valid || !getEl('arm-count').validity.valid) return;
        if (+e.target.value === bearing(draft, activeLeg)) return;
        draft.angles[activeLeg] = +e.target.value;
        inputs();
    };
    getEl('arm-reset').onclick = () => {
        if (!form.reportValidity()) return;
        draft.angles.fill(null);
        inputs();
    };
    getEl('tmc-missing').onchange = e => {
        if (!form.reportValidity()) {
            e.target.value = draft.geometry === 'standard' ? draft.missing : draft.geometry;
            return;
        }
        const value = e.target.value;
        draft.geometry = Object.hasOwn(bearings, value) ? value : 'standard';
        draft.missing = draft.geometry === 'standard' ? Number(value) : -1;
        draft.angles.fill(null);
        draft = normalize(draft);
        inputs();
    };

    function highlightMovement() {
        const selected = document.activeElement?.dataset.movement;
        for (const g of getEl('tmc-preview').querySelectorAll('[data-move]')) {
            g.classList.toggle('is-current', g.dataset.move === selected);
        }
        updateMini();
    }

    // Keep the exported SVG unchanged. The standard template identifies
    // movements by leg and turn, radial drawings by origin and destination.
    function movementTarget(event, data) {
        const group = event?.target.closest('[data-move]');
        if (!group) return null;
        const [a, b] = group.dataset.move.split('-');
        const from = codes.includes(a) ? codes.indexOf(a) : Number(a);
        const to = codes.includes(b) ? codes.indexOf(b) : (from + Number(b) + 1) % 4;
        const values = data.counts[slot(from, to)];
        const shown = times(data);
        const label = event.target.closest('text');
        if (!label) {
            const time = shown.find(t => values[t] != null) ??
                shown.find(t => keys(t, data.extra).some(k => values[k] != null));
            return [from, to, time];
        }
        // A fitted label can report a <text> hit even over a coloured
        // <tspan>. Locate the actual character in the rotated text instead.
        const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(label.getScreenCTM().inverse());
        const index = label.getCharNumAtPosition(point);
        const labels = [...group.querySelectorAll('text')];
        if (shown.length === 2 && labels.length === 1) {
            return [from, to, index >= label.textContent.indexOf('(') ? 'pm' : 'am'];
        }
        // volumeLabels separates base and supplementary values with spaces.
        const time = shown[labels.indexOf(label)];
        const columns = keys(time, data.extra).filter(k => values[k] != null);
        if (label.getAttribute('text-anchor') === 'end') columns.reverse();
        const column = index < 0 ? -1 : label.textContent.slice(0, index).split(' ').length - 1;
        return [from, to, columns[column] ?? time];
    }

    function focusMovement(from, to, key) {
        if (large.open) large.close();
        if (!form.reportValidity()) return false;
        if (activeLeg !== from) {
            activeLeg = from;
            inputs();
        }
        const field = getEl('tmc-' + slot(from, to) + '-' + key);
        field.focus({ preventScroll: true });
        field.select();
        field.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        return true;
    }

    function revealMovement(from, to, key) {
        if (!form.reportValidity()) return false;
        const time = key.slice(0, 2);
        const extra = Object.keys(extras).find(type => key.includes(type));
        if (!times(draft).includes(time)) getEl('tmc-period').value = draft.period = 'both';
        if (extra) getEl('tmc-extra').value = draft.extra = extra;
        activeLeg = from;
        inputs();
        return focusMovement(from, to, key);
    }

    function openMovement(id, from, to, time) {
        const data = records.get(id)?.data;
        if (!data || editor.open || !countKeys.includes(time) || !arms(data).includes(from) ||
            !destinations(data, from).some(move => move.to === to)) return false;
        endSizing();
        edit(data);
        return revealMovement(from, to, time);
    }

    const large = getEl('tmc-large');
    mini.onclick = getEl('tmc-expand').onclick = getEl('tmc-review').onclick = () => {
        large.querySelector('div').innerHTML = diagram(draft);
        large.classList.remove('zoomed');
        getEl('tmc-large-zoom').textContent = 'ขยาย 2 เท่า';
        large.showModal();
    };
    getEl('tmc-preview').onclick = event => {
        const target = movementTarget(event, draft);
        if (target) focusMovement(...target);
        else getEl('tmc-expand').click();
    };
    getEl('tmc-large-zoom').onclick = e => {
        const enlarged = large.classList.toggle('zoomed');
        e.currentTarget.textContent = enlarged ? 'แสดงเต็มวง' : 'ขยาย 2 เท่า';
        const view = large.querySelector('div');
        view.scrollTo((view.scrollWidth - view.clientWidth) / 2, 0);
    };
    getEl('tmc-shrink').onclick = () => large.close();
    large.onclick = event => {
        if (event.target === large) return large.close();
        const target = movementTarget(event, draft);
        if (target) focusMovement(...target);
    };
    const discard = getEl('tmc-discard');
    function draftSnapshot() {
        // Normalise key order and ignore unused slots left by a temporary
        // change to five or six arms. Selecting a leg is not an edit.
        const data = normalize(draft);
        if (!data.counts.slice(16).some(row => Object.keys(row).length)) data.counts.length = 16;
        return JSON.stringify(data);
    }
    function requestClose() {
        if (large.open) return large.close();
        if (discard.open) return discard.close('stay');
        const pendingBearing = +getEl('arm-angle').value !== bearing(draft, activeLeg);
        if (!pendingBearing && !form.querySelector(':invalid') && !invalidCounts.size && draftSnapshot() === initialDraft) {
            editor.close();
            return;
        }
        discard.returnValue = 'stay';
        discard.showModal();
    }
    discard.onclose = () => { if (discard.returnValue === 'discard') editor.close(); };
    editor.oncancel = event => { event.preventDefault(); requestClose(); };
    // One same-document entry absorbs browser Back while the dialog is open.
    function guardBack() {
        if (!history.state?.tmcEditor) history.pushState({ tmcEditor: true }, '');
    }
    window.addEventListener('popstate', () => {
        if (!editor.open) return;
        requestClose();
        if (editor.open) guardBack();
    });
    editor.addEventListener('close', () => {
        if (editor.open) return;
        if (large.open) large.close();
        if (discard.open) discard.close('stay');
        if (history.state?.tmcEditor) history.back();
    });
    getEl('tmc-inputs').addEventListener('focusin', highlightMovement);
    getEl('tmc-inputs').addEventListener('focusout', () => {
        getEl('tmc-preview').querySelector('.is-current')?.classList.remove('is-current');
        updateMini();
    });
    // Enter advances through volumes; only the save button commits a draft.
    form.addEventListener('keydown', event => {
        if (event.key !== 'Enter' || event.isComposing || event.target.tagName !== 'INPUT') return;
        event.preventDefault();
        if (!form.reportValidity()) return;
        const cells = Array.from(getEl('tmc-inputs').querySelectorAll('input:enabled'));
        const nextCell = cells.slice(cells.indexOf(event.target) + 1).find(input => !input.closest('.tmc-excluded'));
        if (nextCell) return nextCell.focus();
        const legs = arms(draft);
        const next = legs[legs.indexOf(activeLeg) + 1];
        if (next == null) return getEl('tmc-save').focus();
        activeLeg = next;
        inputs();
        (getEl('tmc-inputs').querySelector('tr:not(.tmc-excluded) input:enabled') ||
            getEl('tmc-inputs').querySelector('button:enabled'))?.focus();
    });

    function inputRows() {
        if (!radial(draft)) return turns.map((turn, k) => ({
            turn, index: activeLeg * 4 + k, enabled: hasTurn(draft, activeLeg, k),
            movement: activeLeg + '-' + k, delta: ((k + 1) * 90) % 360
        }));
        return destinations(draft, activeLeg).map(({ to, index }) => {
            const delta = turnDelta(draft, activeLeg, to);
            const turn = !delta ? 'กลับรถ' : twoWay(draft.geometry) ? 'ตรง' : armName(draft, to);
            return { turn, index, enabled: true, movement: codes[activeLeg] + '-' + codes[to], delta };
        }).sort((a, b) => (a.delta || 360) - (b.delta || 360));
    }

    function inputs() {
        if (!arms(draft).includes(activeLeg)) activeLeg = arms(draft)[0];
        drawLaneControls();
        const target = getEl('tmc-inputs');
        target.replaceChildren();
        const separate = draft.extra !== 'none';
        const groups = separate ? times(draft).map(time => [time]) : [times(draft)];
        for (const group of groups) {
            const table = L.DomUtil.create('table', '', target);
            const columns = group.flatMap(time => keys(time, draft.extra).map((key, i) => ({
                key, time, label: [periods[time], '+เข้า', '+ออก'][i], color: [navy, inColor.value, outColor.value][i]
            })));
            table.innerHTML = '<thead><tr><th scope="col">ทิศทาง</th>' +
                columns.map(c => `<th scope="col" style="color:${c.color}">${c.label}</th>`).join('') + '</tr></thead>';
            const body = table.createTBody();
            inputRows().forEach(({ turn, index, enabled, movement, delta }) => {
                const row = body.insertRow();
                row.innerHTML = `<th scope="row"><span><svg aria-hidden="true" viewBox="-21 -32 42 38">${movementArrow(delta)}</svg>${turn}</span></th>`;
                if (!enabled) row.classList.add('tmc-inactive');
                else {
                    const cell = row.cells[0], caption = cell.firstElementChild;
                    const button = L.DomUtil.create('button', 'tmc-exclude', cell);
                    button.type = 'button';
                    button.dataset.slot = index;
                    button.setAttribute('aria-label', 'ไม่มีหรือห้ามเลี้ยว · ' + armName(draft, activeLeg) + ' ' + turn);
                    button.setAttribute('aria-pressed', String(isExcluded(draft, index)));
                    button.append(caption);
                    row.classList.toggle('tmc-excluded', isExcluded(draft, index));
                    button.onclick = () => {
                        const exclude = !isExcluded(draft, index);
                        setExcluded(draft, index, exclude);
                        // The morning and evening tables share one movement state.
                        for (const el of target.querySelectorAll(`.tmc-exclude[data-slot="${index}"]`)) {
                            el.setAttribute('aria-pressed', String(exclude));
                            el.closest('tr').classList.toggle('tmc-excluded', exclude);
                        }
                        preview();
                    };
                }
                for (const col of columns) {
                    const input = L.DomUtil.create('input', '', row.insertCell());
                    input.id = 'tmc-' + index + '-' + col.key;
                    input.dataset.movement = movement;
                    input.enterKeyHint = 'next';
                    input.setAttribute('aria-label', [armName(draft, activeLeg), turn, periods[col.time], col.key === col.time ? '' : col.label].join(' ').trim());
                    input.inputMode = 'numeric';
                    input.autocomplete = 'off';
                    input.disabled = !enabled;
                    input.placeholder = '–';
                    input.style.color = col.color;
                    const message = 'กรอกจำนวนเต็ม 0 ถึง 999,999 หรือเว้นว่าง';
                    input.value = enabled ? invalidCounts.get(input.id) ?? draft.counts[index][col.key] ?? '' : '';
                    if (invalidCounts.has(input.id)) input.setCustomValidity(message);
                    // Typing 1000000 one key at a time passes through valid
                    // prefixes. Keep the value from before this edit.
                    let previous = draft.counts[index][col.key];
                    input.onfocus = () => { previous = draft.counts[index][col.key]; };
                    input.oninput = () => {
                        const raw = input.value.trim();
                        const error = raw && !/^(?:\d{1,6}|\d{1,3},\d{3})$/.test(raw);
                        input.setCustomValidity(error ? message : '');
                        if (error) invalidCounts.set(input.id, input.value);
                        else invalidCounts.delete(input.id);
                        const value = error ? previous : raw ? Number(raw.replace(',', '')) : undefined;
                        if (value === undefined) delete draft.counts[index][col.key];
                        else draft.counts[index][col.key] = value;
                        preview();
                    };
                }
            });
        }
        preview();
    }

    codes.forEach((direction, i) => {
        const button = L.DomUtil.create('button', '', getEl('tmc-directions'));
        button.type = 'button';
        button.textContent = direction;
        button.onclick = () => {
            if (!form.reportValidity()) return;
            activeLeg = i;
            inputs();
        };
    });

    for (const key of fields) {
        const control = getEl('tmc-' + key);
        control.addEventListener('input', () => {
            const rebuild = key === 'period' || key === 'extra';
            const rotate = key === 'angle' && radial(draft);
            if ((rebuild && !form.reportValidity()) || (rotate && getEl('arm-editor').querySelector(':invalid'))) {
                control.value = draft[key];
                return;
            }
            draft[key] = typeof draft[key] === 'number' ? Number(control.value) : control.value;
            if (rebuild || rotate) inputs();
            else preview();
        });
    }

    function edit(data, pin = null) {
        draftPin = pin;
        draft = normalize(data);
        initialDraft = draftSnapshot();
        invalidCounts.clear();
        getEl('tmc-missing').value = draft.geometry === 'standard' ? draft.missing : draft.geometry;
        activeLeg = 0;
        const exists = records.has(data.id);
        getEl('tmc-delete').hidden = !exists;
        getEl('tmc-size').disabled = !!draft.layoutLocked;
        for (const key of fields) getEl('tmc-' + key).value = draft[key];
        getEl('arm-editor').open = false;
        totals.open = false;
        inputs();
        editor.showModal();
        guardBack();
        if (matchMedia('(pointer: fine)').matches) getEl('tmc-name').focus();
        else getEl('tmc-heading').focus();
        form.querySelector('.tmc-body').scrollTop = 0;
    }

    form.onsubmit = event => {
        event.preventDefault();
        if (invalidCounts.size || !form.reportValidity()) return;
        if (!validAngles(draft)) {
            getEl('tmc-error').textContent = 'กรุณาปรับมุมให้แต่ละขาห่างกันอย่างน้อย 30°';
            return;
        }
        const visible = visibleCounts(draft).some(values => labelLines(draft, values));
        if (!visible) {
            getEl('tmc-error').textContent = 'กรอกปริมาณอย่างน้อยหนึ่งทิศทางในช่วงเวลาที่เลือก';
            getEl('tmc-inputs').querySelector('input:enabled')?.focus();
            return;
        }
        draft.name = draft.name.trim();
        if (draftPin) {
            draft.pinId = pinIdFor(draftPin);
            draft = normalize(draft);
        }
        editor.close();
        closeSurveyTools();
        saveChange(draft, draft.id);
        showToast('ลากวงเพื่อย้าย · ลากปุ่มมุมขวาล่างเพื่อย่อขยาย');
    };
    getEl('tmc-cancel').onclick = getEl('tmc-close').onclick = requestClose;
    getEl('tmc-delete').onclick = async () => {
        if (!await confirmAction('ลบแผนภาพ TMC', 'ลบแผนภาพ ' + title(draft) + ' และปริมาณทุกช่วงเวลาของแยกนี้หรือไม่', 'ลบแผนภาพ')) return;
        editor.close();
        saveChange(null, draft.id);
    };

    function cancelPlacement() {
        endSizing();
        if (!placement) return;
        placement = false;
        getEl('tmc-place').hidden = true;
        map.getContainer().classList.remove('tmc-placing');
        updateEmptyState();
    }

    function place(point, name = '', pin = null) {
        if (!placement) return;
        cancelPlacement();
        let id = 1;
        while (records.has(id)) id++;
        const last = Array.from(records.values()).at(-1)?.data;
        const size = Math.min(last?.size ?? 320, Math.max(160, Math.floor(Math.min(innerWidth * .57, innerHeight * .47) / 10) * 10));
        const p = map.latLngToContainerPoint(point), view = map.getSize();
        const center = L.point(Math.max(size / 2, Math.min(view.x - size / 2, p.x + (p.x < view.x / 2 ? 1 : -1) * (size / 2 + 60))),
            Math.max(size * .56, Math.min(view.y - size / 2, p.y + (p.y < view.y / 2 ? 1 : -1) * (size / 2 + 50))));
        edit({ id, point, name, size, offset: [center.x - p.x, center.y - p.y],
            style: last?.style, period: last?.period, extra: last?.extra }, pin);
    }

    getEl('tmc-add').onclick = () => {
        closeSurveyTools();
        stopAllDrawing();
        placement = true;
        getEl('tmc-place').hidden = false;
        map.getContainer().classList.add('tmc-placing');
        updateEmptyState();
    };
    getEl('tmc-stop').onclick = cancelPlacement;
    controlsContainer.addEventListener('click', cancelPlacement, true);
    map.on('contextmenu', cancelPlacement);
    map.on('click', e => place(e.latlng));

    function pinIdFor(marker) {
        return marker.pinId ??= crypto.getRandomValues(new Uint32Array(4)).join('-');
    }

    // Older projects only have coordinates. Never guess between overlapping
    // pins or independent diagrams, or transfer an existing link by proximity.
    function diagramFor(marker, rows) {
        if (marker.pinId) {
            const linked = rows.filter(row => row?.pinId === marker.pinId);
            if (linked.length) return linked.length === 1 ? linked[0] : null;
        }
        const point = marker.getLatLng();
        const isTmc = pin => SURVEY_TYPES[pin.pointType].prefix === 'TMC';
        if (!isTmc(marker) || markers.some(m => m !== marker && isTmc(m) && point.equals(m.getLatLng()))) return null;
        const matches = rows.filter(row => !row?.pinId && Number.isFinite(row?.point?.lat) &&
            Number.isFinite(row.point.lng) && point.equals(row.point));
        return matches.length === 1 ? matches[0] : null;
    }

    function followPin(marker) {
        const active = diagramFor(marker, tmc.serialize());
        const group = active && records.get(active.id);
        const rows = study.serialize().scenarios.map(({ state }) =>
            Array.isArray(state?.tmc) && diagramFor(marker, state.tmc)).filter(Boolean);
        if (active) rows.push(active);
        if (!rows.length) return;
        const move = () => {
            const point = latLngPlain(marker.getLatLng());
            for (const row of rows) {
                row.pinId = pinIdFor(marker);
                row.point = point;
            }
            group?.target.setLatLng(point);
            group?.bubble.setLatLng(point);
        };
        marker.on('drag', move);
        marker.once('dragend', () => {
            marker.off('drag', move);
            drawBalances();
            recordHistory();
            autosaveNow();
        });
    }

    return {
        get count() { return records.size; },
        get placing() { return !!placement; },
        get auditing() { return !!balanceView; },
        get colors() {
            return defaultsSelected() ? undefined : { in: inColor.value, out: outColor.value };
        },
        cancelPlacement, endSizing, openSizing, place, legend, normalize, restoreColors, armName, missingBase, openMovement, resetTable,
        comparison, followPin,
        slot, isExcluded, restrictedVolumes,
        forPin(marker) {
            const row = diagramFor(marker, tmc.serialize());
            if (row) {
                cancelPlacement();
                return edit(row, marker);
            }
            placement = true;
            place(marker.getLatLng(), marker.labelText || marker.code, marker);
        },
        get links() { return links; },
        checkBounds(check) {
            for (const { data, bubble, target } of records.values()) {
                check(data.point, bubble.getElement(), 'TMC ' + number(data.id) + (data.name ? ' ' + data.name : ''), 'bubble', data);
                check(data.point, target.getElement()?.querySelector('svg > circle'), 'เลข TMC ' + number(data.id), 'badge', data);
            }
        },
        serialize: () => Array.from(records.values(), record => record.data),
        setVisible(visible) { if (visible) layers.addTo(map); else layers.remove(); },
        restore(rows, pairs = []) {
            endAlign();
            closeBalances();
            if (importReview.open) importReview.close('cancel');
            links = Array.isArray(pairs) ? pairs.filter(p => [p?.out, p?.in].every(a =>
                Array.isArray(a) && a.length === 2 && a.every(Number.isSafeInteger)) &&
                Number.isSafeInteger(p.limit) && p.limit >= 0) : [];
            cancelPlacement();
            if (editor.open) editor.close();
            layers.clearLayers();
            records.clear();
            if (Array.isArray(rows)) {
                for (const row of rows) {
                    const data = normalize(row);
                    if (data && !records.has(data.id)) add(data);
                }
            }
            refreshList();
        }
    };
})();

// One locally embedded site plan. Bounds refer to the unrotated image.
const planOverlay = (() => {
    const pane = map.createPane('planPane');
    pane.style.zIndex = 375;
    pane.style.pointerEvents = 'none';
    const handles = L.layerGroup();
    const error = getEl('plan-error');
    let data = null, image = null;
    const pair = p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite) &&
        Math.abs(p[0]) <= 85.051129 && Math.abs(p[1]) <= 180;
    const valid = (nw, se) => pair(nw) && pair(se) && nw[0] > se[0] && nw[1] < se[1];
    const asPair = p => [p.lat, p.lng];
    const bounds = () => L.latLngBounds(data.nw, data.se);
    function finish() {
        handles.clearLayers();
        handles.remove();
        getEl('plan-edit').hidden = true;
    }
    function display() {
        if (!image) return;
        if (hiddenLayers.has('plan')) {
            finish();
            image.remove();
        } else image.addTo(map);
    }
    function render() {
        getEl('plan-settings').hidden = !data;
        error.textContent = '';
        if (!data) return;
        getEl('plan-name').textContent = data.name;
        for (const key of ['nw', 'se']) getEl('plan-' + key).value = data[key].map(v => v.toFixed(7)).join(', ');
        updateImage();
    }
    // Keep draft coordinates intact until the user applies them.
    function updateImage() {
        image.setBounds(bounds()).setOpacity(data.opacity / 100);
        for (const key of ['opacity', 'angle']) {
            getEl('plan-' + key).value = data[key];
            getEl('plan-' + key + '-value').textContent = data[key] + (key === 'angle' ? '°' : '%');
        }
    }
    function restore(row) {
        finish();
        image?.remove();
        image = data = null;
        if (row && typeof row.src === 'string' && row.src.length <= 7000000 &&
            /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(row.src) && valid(row.nw, row.se)) {
            data = { name: String(row.name || 'ผัง').slice(0, 160), src: row.src, nw: row.nw, se: row.se,
                opacity: Number.isFinite(row.opacity) ? Math.max(0, Math.min(row.opacity, 100)) : 65,
                angle: Number.isFinite(row.angle) ? Math.max(-180, Math.min(row.angle, 180)) : 0 };
            // Append the rotation after Leaflet has positioned the overlay.
            const PlanImage = L.ImageOverlay.extend({
                _reset() {
                    L.ImageOverlay.prototype._reset.call(this);
                    this._image.style.transformOrigin = 'center center';
                    this._image.style.transform += ' rotate(' + data.angle + 'deg)';
                }
            });
            image = new PlanImage(data.src, bounds(), { pane: 'planPane', className: 'site-plan', interactive: false });
            display();
        }
        render();
    }
    getEl('plan-file').onchange = async event => {
        const file = event.target.files[0];
        event.target.value = '';
        if (!file) return;
        try {
            if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) throw Error();
            const src = await new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(reader.result);
                reader.onerror = reject;
                reader.readAsDataURL(file);
            });
            const img = new Image();
            img.src = src;
            await img.decode();
            if (data && !await confirmAction('เปลี่ยนผังซ้อน', 'ใช้ผังใหม่แทน ' + data.name + ' หรือไม่', 'แทนที่ผัง')) return;
            const centre = map.getSize().divideBy(2);
            const size = L.point(img.naturalWidth, img.naturalHeight);
            const delta = size.multiplyBy(.62 * Math.min(centre.x / size.x, centre.y / size.y));
            const nw = asPair(map.containerPointToLatLng(centre.subtract(delta)));
            const se = asPair(map.containerPointToLatLng(centre.add(delta)));
            if (!valid(nw, se)) throw Error();
            hiddenLayers.delete('plan');
            restore({ src, name: file.name, nw, se });
            updateLegend();
            recordHistory();
            autosaveNow();
        } catch {
            error.textContent = 'ตรวจชนิดภาพ ขนาดไม่เกิน 5 MB และตำแหน่งวางบนแผนที่';
        }
    };
    for (const key of ['angle', 'opacity']) {
        const slider = getEl('plan-' + key);
        slider.oninput = () => {
            data[key] = +slider.value;
            updateImage();
        };
        slider.onchange = recordHistory;
    }
    getEl('plan-apply').onclick = () => {
        const nw = parseLatLng(getEl('plan-nw').value), se = parseLatLng(getEl('plan-se').value);
        if (!nw || !se || !valid(asPair(nw), asPair(se))) {
            error.textContent = 'ตรวจพิกัดซ้ายบนและขวาล่าง';
            return;
        }
        data.nw = asPair(nw);
        data.se = asPair(se);
        render();
        recordHistory();
    };
    getEl('plan-fit').onclick = () => {
        hiddenLayers.delete('plan');
        display();
        closeSurveyTools();
        // Leaflet's image bounds omit CSS rotation around the projected centre.
        const nw = map.project(data.nw), se = map.project(data.se);
        const centre = nw.add(se).divideBy(2), half = se.subtract(nw).divideBy(2);
        const angle = data.angle * Math.PI / 180;
        const cos = Math.abs(Math.cos(angle)), sin = Math.abs(Math.sin(angle));
        const extent = L.point(half.x * cos + half.y * sin, half.x * sin + half.y * cos);
        const visible = L.latLngBounds(map.unproject(centre.subtract(extent)), map.unproject(centre.add(extent)));
        const size = map.getSize(), legend = visibleLegend().getBoundingClientRect();
        const top = getEl('map-header').getBoundingClientRect().bottom + 10;
        const bottom = size.y - (getEl('map-dock').getBoundingClientRect().top || size.y) + 12;
        // Allow for the dock, zoom controls and a draggable legend without moving them.
        let padding = [24, top, 76, bottom];
        if (legend.width) {
            const options = [
                [legend.right + 10, top, 76, bottom], [24, top, size.x - legend.left + 10, bottom],
                [24, legend.bottom + 10, 76, bottom], [24, top, 76, size.y - legend.top + 10]
            ];
            const scale = ([l, t, r, b]) => Math.min((size.x - l - r) / extent.x, (size.y - t - b) / extent.y);
            const best = options.sort((a, b) => scale(b) - scale(a))[0];
            if (scale(best) > 0) padding = best;
        }
        map.fitBounds(visible, { paddingTopLeft: padding.slice(0, 2), paddingBottomRight: padding.slice(2),
            maxZoom: 18, animate: false });
        updateLegend();
    };
    getEl('plan-remove').onclick = async () => {
        if (!await confirmAction('ลบผังซ้อน', 'ลบผัง ' + data.name + ' หรือไม่', 'ลบผัง')) return;
        restore(null);
        updateLegend();
        recordHistory();
    };
    getEl('plan-drag').onclick = () => {
        closeSurveyTools();
        hiddenLayers.delete('plan');
        display();
        handles.addTo(map);
        getEl('plan-edit').hidden = false;
        const centre = () => map.unproject(map.project(data.nw).add(map.project(data.se)).divideBy(2));
        const positions = () => [data.nw, data.se, centre()];
        const points = positions().map((p, i) => L.marker(p, { draggable: true, zIndexOffset: 2000,
            pane: 'tmcPane', icon: L.divIcon({ className: 'plan-handle' + (i === 2 ? ' move' : ''),
                html: ['↖', '↘', '✥'][i], iconSize: [32, 32] }) }).addTo(handles));
        const frame = L.rectangle(bounds(), { color: '#1560a7', fill: false, weight: 2, dashArray: '5 5', interactive: false }).addTo(handles);
        points.forEach((m, i) => {
            m.on('drag', () => {
                let { nw, se } = data;
                if (i === 2) {
                    const delta = map.project(m.getLatLng()).subtract(map.project(centre()));
                    [nw, se] = [nw, se].map(p => asPair(map.unproject(map.project(p).add(delta))));
                } else if (i === 0) nw = asPair(m.getLatLng());
                else se = asPair(m.getLatLng());
                if (!valid(nw, se)) return;
                Object.assign(data, { nw, se });
                render();
                frame.setBounds(bounds());
                positions().forEach((p, j) => { if (j !== i) points[j].setLatLng(p); });
            });
            m.on('dragend', () => { m.setLatLng(positions()[i]); recordHistory(); });
        });
    };
    getEl('plan-done').onclick = finish;
    return { get data() { return data; }, restore, display, finish,
        async ready() { if (image && map.hasLayer(image)) await image.getElement().decode(); } };
})();

// Scenarios own traffic data. Station geometry, drawing layers, site plan and
// saved camera positions are shared. Only inactive scenarios need a second copy.
const study = (() => {
    const initial = 'ปัจจุบัน';
    const caseSelect = getEl('case-select'), caseInput = getEl('case-name');
    const error = getEl('case-error'), batchError = getEl('batch-error');
    const scenarios = new Map();
    let active = initial, views = [], busy = false, stopped = false;
    const current = () => ({ tmc: tmc.serialize(), links: tmc.links, flows, period: flowPeriod.value,
        mode: flowMode.value, roads: [...flowRoads] });
    const nameOf = text => typeof text === 'string' ? text.trim().slice(0, 60) : '';
    const viewFormat = v => v.paper === 'screen' || Object.hasOwn(PAPER_MM, v.paper) ||
        Object.hasOwn(IMAGE_PX, v.paper) || (v.paper === 'custom' && validPixels(v.width, v.height));
    const viewDimensions = () => ({ width: exportWidth.valueAsNumber, height: exportHeight.valueAsNumber });
    function viewCaption(view) {
        if (view.paper === 'screen') return 'เต็มจอ';
        if (view.paper === 'custom') return view.width + ' × ' + view.height;
        if (Object.hasOwn(IMAGE_PX, view.paper)) return IMAGE_PX[view.paper].join(' × ');
        return view.paper.toUpperCase();
    }
    const validView = v => nameOf(v?.name) && Number.isFinite(v.center?.lat) && Math.abs(v.center.lat) <= 90 &&
        Number.isFinite(v.center.lng) && Number.isFinite(v.zoom) && v.zoom >= 0 && v.zoom <= 24 &&
        availableBase(v.base) && typeof v.paper === 'string' && viewFormat(v) && ['150','200','300'].includes(v.dpi);

    function serialize() {
        return { active, links: tmc.links, views, plan: planOverlay.data,
            scenarios: [...scenarios].map(([name, state]) => name === active ? { name } : { name, state }) };
    }
    function restore(state) {
        active = nameOf(state.active) || initial;
        scenarios.clear();
        if (Array.isArray(state.scenarios)) {
            for (const row of state.scenarios) {
                const name = nameOf(row?.name);
                if (name && !scenarios.has(name)) scenarios.set(name, row.state && typeof row.state === 'object' ? row.state : {});
            }
        }
        scenarios.set(active, null);
        views = Array.isArray(state.views) ? state.views.filter(validView).map(view => {
            if (!Object.hasOwn(view, 'legendLayout')) return view;
            const clean = { ...view, legendLayout: readLegendLayout(view.legendLayout) };
            if (!clean.legendLayout) delete clean.legendLayout;
            return clean;
        }) : [];
        planOverlay.restore(state.plan);
        tmc.resetTable();
        refresh();
    }
    function refresh() {
        error.textContent = caseInput.value = '';
        caseSelect.replaceChildren(...[...scenarios.keys()].map(name => new Option(name, name)));
        caseSelect.value = active;
        getEl('case-delete').disabled = scenarios.size === 1;
        document.querySelectorAll('.case-caption').forEach(p => { p.textContent = 'สถานการณ์ · ' + active; });
        refreshViews();
    }
    function showTraffic(state) {
        tmc.restore(state.tmc, state.links);
        restoreTraffic(state);
        updateLegend();
    }
    function activate(name, discard = false) {
        if (!discard) scenarios.set(active, current());
        const state = scenarios.get(name);
        active = name;
        scenarios.set(active, null);
        showTraffic(state);
        tmc.resetTable();
        changed();
    }
    function changed() {
        refresh();
        recordHistory();
        autosaveNow();
    }
    caseSelect.onchange = () => { if (caseSelect.value !== active) activate(caseSelect.value); };
    for (const action of ['new', 'copy', 'rename']) {
        getEl('case-' + action).onclick = () => {
            const name = nameOf(caseInput.value);
            if (!name || scenarios.has(name)) {
                error.textContent = 'กรอกชื่อที่ไม่ซ้ำกับสถานการณ์เดิม';
                return;
            }
            if (action === 'rename') {
                scenarios.delete(active);
                active = name;
                scenarios.set(name, null);
                changed();
            } else {
                scenarios.set(name, action === 'copy' ? current() : {});
                activate(name);
            }
        };
    }
    getEl('case-delete').onclick = async () => {
        if (scenarios.size < 2 || !await confirmAction('ลบสถานการณ์', 'ลบสถานการณ์ “' + active + '” และข้อมูลจราจรในชุดนี้หรือไม่', 'ลบสถานการณ์')) return;
        scenarios.delete(active);
        activate(scenarios.keys().next().value, true);
    };

    const pinKey = m => JSON.stringify([m.code, m.getLatLng().lat, m.getLatLng().lng]);
    const frameCentre = rect => L.point(rect.left + rect.width / 2, rect.top + rect.height / 2);
    function capture(name, framed) {
        const frame = framed && exportPaper.value !== 'screen' ? exportFrame.getBoundingClientRect() : null;
        return { name, center: latLngPlain(frame ? map.containerPointToLatLng(frameCentre(frame)) : map.getCenter()),
            zoom: map.getZoom(), base: currentBaseMapName, hidden: [...hiddenLayers],
            paper: framed ? exportPaper.value : 'screen', dpi: exportDpi.value, title: exportTitle.value,
            ...(framed && { framed: true }),
            ...(framed && exportPaper.value === 'custom' && viewDimensions()),
            ...(framed && exportSettings.hidden && { compact: true }),
            legend: framed ? exportLegend.checked : legendVisible, labels: framed ? exportLabels.checked : areLabelsVisible,
            ...(activeLegendLayout() && { legendLayout: activeLegendLayout() }),
            north: exportNorth.checked, scale: exportScale.checked, expanded: reportTemplate.open,
            layout: { ...activeLayout() },
            bubbles: tmc.serialize().map(({ id, pinId, point, offset, badgeOffset, size, positionLocked, layoutLocked }) =>
                ({ id, ...(pinId && { pinId }), point, offset, size, ...(badgeOffset && { badgeOffset }), ...(positionLocked && { positionLocked }),
                    ...(layoutLocked && { layoutLocked }) })),
            labelsAt: markers.map(m => {
                const offset = labelOffsetFor(m), pinOffset = pinOffsetFor(m);
                return { key: pinKey(m), ...(pinOffset && { pinOffset }), ...(offset && { offset }),
                    ...(labelLockedFor(m) && { labelLocked: true }) };
            }) };
    }
    async function saveView(framed) {
        const name = nameOf(prompt('ชื่อมุมมอง', 'มุมมอง ' + (views.length + 1)));
        if (!name) return;
        const i = views.findIndex(v => v.name === name);
        if (i >= 0 && !await confirmAction('บันทึกทับมุมมอง', 'แทนที่มุมมอง “' + name + '” ที่บันทึกไว้หรือไม่', 'บันทึกทับ')) return;
        views[i < 0 ? views.length : i] = capture(name, framed);
        changed();
        showToast('บันทึกมุมมอง ' + name + ' แล้ว');
    }
    getEl('view-add').onclick = () => saveView(false);
    getEl('save-frame').onclick = () => saveView(true);
    getEl('view-frame').onclick = () => {
        closeSurveyTools();
        if (exportPaper.value === 'screen') exportPaper.value = lastFrame;
        openExportPanel();
    };

    function applyControls(view) {
        exportPaper.value = view.paper;
        if (view.paper === 'custom') [exportWidth.value, exportHeight.value] = [view.width, view.height];
        compactExport(view.compact === true);
        exportDpi.value = view.dpi;
        exportTitle.value = view.title || '';
        exportNorth.checked = !!view.north;
        exportScale.checked = !!view.scale;
        exportLabels.checked = !!view.labels;
        exportLegend.checked = !!view.legend;
        reportTemplate.open = !!view.expanded;
    }
    function applyLabels(view) {
        const positions = new Map();
        if (Array.isArray(view.labelsAt)) for (const item of view.labelsAt) {
            if (typeof item?.key !== 'string') continue;
            // Several unnumbered pins can have the exact same coordinate.
            if (!positions.has(item.key)) positions.set(item.key, []);
            positions.get(item.key).push(item);
        }
        for (const marker of markers) {
            const item = positions.get(pinKey(marker))?.shift();
            if (!item) continue;
            positionPin(marker, pixelOffset(item.pinOffset));
            positionLabel(marker, pixelOffset(item.offset));
            setLabelLock(marker, !!labelOffsetFor(marker) && item.labelLocked === true);
        }
    }
    function showLayers(view) {
        setLegendLayout(readLegendLayout(view.legendLayout));
        if (exportLayout) exportLayout.options = layoutOptions(view.layout);
        else mapLayout = layoutOptions(view.layout);
        syncLayoutOptions();
        restoreLayers(view);
        legendVisible = !!view.legend;
        toggleLegendBtn.setAttribute('aria-pressed', String(legendVisible));
        areLabelsVisible = !!view.labels;
        applyLabelVisibility();
        applyLabels(view);
        updateLegend();
    }
    async function applyView(view, time) {
        await switchBaseMap(view.base, { remember: false });
        if (currentBaseMapName !== view.base) throw Error('เปิดพื้นหลังของมุมมองนี้ไม่ได้');
        const framed = view.paper !== 'screen' || view.framed === true || busy;
        if (framed) beginExportLayout();
        const offsets = new Map();
        if (Array.isArray(view.bubbles)) for (const item of view.bubbles) if (item?.point) offsets.set(item.id, item);
        const rows = tmc.serialize().map(row => {
            const layout = offsets.get(row.id);
            const same = layout && (layout.pinId ? row.pinId === layout.pinId :
                row.point.lat === layout.point.lat && row.point.lng === layout.point.lng);
            return { ...row, ...(same ? { size: layout.size, offset: layout.offset, badgeOffset: layout.badgeOffset,
                positionLocked: layout.positionLocked, layoutLocked: layout.layoutLocked } : {}), period: time || row.period };
        });
        tmc.restore(rows, tmc.links);
        showLayers(view);
        applyControls(view);
        map.setView(view.center, view.zoom, { reset: true, animate: false });
        cancelAnimationFrame(zoomLayoutFrame);
        if (framed) {
            openExportPanel({ restore: true });
            if (view.paper !== 'screen') {
                const frame = exportFrame.getBoundingClientRect();
                const delta = map.getSize().divideBy(2).subtract(frameCentre(frame)).round();
                map.panBy(delta, { animate: false });
            }
        }
    }
    function checkbox(box, name, index, caption = name) {
        const label = L.DomUtil.create('label', 'survey-line', box);
        const check = L.DomUtil.create('input', '', label);
        check.type = 'checkbox';
        check.value = index;
        check.checked = true;
        check.onchange = batchCount;
        label.append(caption);
    }
    function refreshViews() {
        const list = getEl('view-list'), choices = getEl('batch-cases');
        list.replaceChildren();
        choices.replaceChildren();
        for (const name of scenarios.keys()) checkbox(choices, name, name);
        views.forEach((view, i) => {
            const row = L.DomUtil.create('div', 'work-actions', list);
            checkbox(row, view.name, i, view.name + ' · ' + viewCaption(view));
            const go = L.DomUtil.create('button', '', row);
            go.textContent = 'เปิด';
            go.onclick = async () => {
                closeSurveyTools();
                try { await applyView(view); recordHistory(); }
                catch (err) { closeExportPanel(); showToast(err.message); }
            };
            const remove = L.DomUtil.create('button', 'danger', row);
            remove.textContent = 'ลบ';
            remove.onclick = async () => {
                if (!await confirmAction('ลบมุมมอง', 'ลบมุมมอง “' + view.name + '” หรือไม่', 'ลบมุมมอง')) return;
                views.splice(i, 1);
                changed();
            };
        });
        batchError.textContent = '';
        batchCount();
    }

    const chosen = id => Array.from(getEl(id).querySelectorAll('input:checked'), el => el.value);
    const batchTimes = () => ['am', 'pm', 'both'].filter(key => getEl('batch-' + key).checked);
    function batchCount() {
        const count = chosen('view-list').length * chosen('batch-cases').length * batchTimes().length;
        getEl('batch-run').textContent = 'ส่งออก ZIP · ' + count + ' ภาพ';
        getEl('batch-pdf').textContent = 'ดู PDF · ' + count + ' หน้า';
        getEl('batch-pdf').disabled = getEl('batch-check').disabled = getEl('batch-run').disabled = !count;
    }
    for (const key of ['am', 'pm', 'both']) getEl('batch-' + key).onchange = batchCount;

    // Isolate temporary render state from the undo stack and periodic autosave.
    const progress = getEl('batch-progress'), status = getEl('batch-status');
    const stop = () => { stopped = true; status.textContent = 'กำลังหยุดหลังภาพนี้…'; };
    getEl('batch-stop').onclick = stop;
    progress.oncancel = e => { e.preventDefault(); stop(); };
    async function openReviewJob({ view, name, time }, issue) {
        if (name !== active) activate(name);
        if (issue.flow) {
            if (surveyTools.hidden) surveyToggle.click();
            openSurveyTab(getEl('tab-flow'));
            return;
        }
        closeSurveyTools();
        if (!issue.movement) {
            try { await applyView({ ...view, framed: true }, time); }
            catch (err) { closeExportPanel(); showToast(err.message); return; }
        }
        locateReportIssue(issue);
    }
    getEl('batch-check').onclick = () => runBatch('check');
    getEl('batch-run').onclick = () => runBatch('zip');
    getEl('batch-pdf').onclick = () => runBatch('pdf');
    async function runBatch(format) {
        const checkOnly = format === 'check', pdf = format === 'pdf';
        const start = getEl('batch-start').valueAsNumber;
        if (busy || flowJob || !Number.isInteger(start) || start < 1 || start > 99999) {
            batchError.textContent = flowJob ? 'รอคำนวณเส้นทางให้เสร็จก่อน' : 'ระบุเลขรูป 1–99999';
            return;
        }
        const original = current(), screen = capture('', false);
        const controls = { ...screen, ...viewDimensions(), paper: exportPaper.value, legend: exportLegend.checked, labels: exportLabels.checked };
        const savedFrame = lastFrame;
        const savedFigure = reportFigure.value, savedSource = flowSource.value;
        const jobs = chosen('view-list').flatMap(i => chosen('batch-cases').flatMap(name =>
            batchTimes().map(time => ({ view: views[i], name, time }))));
        if (!jobs.length) return;
        const periods = { am: 'เช้า', pm: 'เย็น', both: 'เช้า (เย็น)' };
        batchError.textContent = '';
        if (format === 'zip') {
            recordHistory();
            autosaveNow();
        }
        busy = true;
        stopped = false;
        status.textContent = checkOnly ? 'กำลังตรวจภาพ' : pdf ? 'กำลังเตรียมตัวอย่าง PDF' : 'กำลังเตรียมไฟล์ ZIP';
        progress.showModal();
        const reports = [], pages = [];
        let result = '';
        try {
            if (checkOnly || pdf) await document.fonts.ready;
            else if (!window.JSZip) await loadScript('https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js');
            const zip = format === 'zip' ? new JSZip() : null;
            for (const [i, { view, name, time }] of jobs.entries()) {
                if (stopped) break;
                const label = [view.name, name, periods[time]].join(' · ');
                const issues = [];
                status.textContent = (i + 1) + '/' + jobs.length + ' · ' + label;
                showTraffic(name === active ? original : scenarios.get(name));
                if (flows.length && flowMode.value !== 'off') {
                    const match = flows.find(row => [time, periods[time]].includes(row.period.trim().toLowerCase()));
                    if (match) flowPeriod.value = match.period;
                    else if (checkOnly) issues.push({ text: 'ไม่มีช่วง' + periods[time] + ' ในตารางปริมาณรถ', flow: true });
                    else throw Error('ไม่มีช่วง ' + periods[time] + ' ในตารางปริมาณรถของ ' + name + ' กรุณาเลือกช่วงที่มีหรือปิดชั้นปริมาณรถ');
                }
                await applyView(view, time);
                reportFigure.value = start + i;
                if (!pdf) exportTitle.value = [view.title, label].filter(Boolean).join(' · ');
                if (stopped) break;
                if (checkOnly) {
                    layoutExportFrame();
                    await new Promise(resolve => requestAnimationFrame(resolve));
                    exportIssues(issues);
                    reports.push({ view, name, time, title: 'รูป ' + (start + i) + ' · ' + label, issues });
                    closeExportPanel();
                    continue;
                }
                const blob = await runExport(true, pdf ? { page: i + 1, total: jobs.length, label, view: view.name } : null);
                if (!blob) { stopped = true; break; }
                if (pdf) {
                    pages.push(blob);
                    continue;
                }
                const filename = String(start + i).padStart(3, '0') + '-' + label.replace(/[\\/:*?"<>|\u0000-\u001F]/g, '_');
                zip.file(filename + '.png', blob);
            }
            if (!stopped && zip) {
                status.textContent = 'กำลังรวมภาพใน ZIP';
                const zipBlob = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
                if (!stopped) downloadBlob(zipBlob, 'MapTools-' + jobs.length + '.zip');
            }
            if (checkOnly || pdf) result = stopped ? (pdf ? 'ยกเลิกการส่งออกแล้ว' : 'หยุดตรวจภาพแล้ว') : '';
            else result = stopped ? 'ยกเลิกการส่งออกแล้ว' : 'ส่งออกแล้ว ' + jobs.length + ' ภาพ';
        } catch (err) {
            batchError.textContent = (checkOnly ? 'ตรวจภาพไม่สำเร็จ · ' : 'ส่งออกไม่สำเร็จ · ') + err.message;
        } finally {
            try {
                closeExportPanel();
                reportFigure.value = savedFigure;
                applyControls(controls);
                lastFrame = savedFrame;
                [exportWidth.value, exportHeight.value] = [controls.width, controls.height];
                await switchBaseMap(screen.base, { remember: false });
                showTraffic(original);
                flowSource.value = savedSource;
                showLayers(screen);
                map.setView(screen.center, screen.zoom, { reset: true, animate: false });
            } finally {
                busy = false;
                progress.close();
                if (result) showToast(result);
            }
        }
        if (!stopped && !batchError.textContent) {
            if (checkOnly) showReportReview(reports, openReviewJob);
            if (pdf) pdfPreview(pages);
        }
    }
    return { serialize, restore, get busy() { return busy; },
        hasData: () => !!planOverlay.data || !!views.length || scenarios.size > 1 || active !== initial };
})();

// Read-only comparison. The active scenario lives on the map, while the
// remaining scenarios own their own saved counts. Never activate either one.
(() => {
    const dialog = getEl('comparison-review');
    const before = getEl('comparison-before'), after = getEl('comparison-after');
    const point = getEl('comparison-point'), period = getEl('comparison-period');
    const status = getEl('comparison-status'), feedback = getEl('comparison-feedback');
    const content = getEl('comparison-content'), charts = getEl('comparison-charts'), rows = getEl('comparison-rows');
    const png = getEl('comparison-png'), pdf = getEl('comparison-pdf');
    const cases = new Map();
    const labels = ['ก่อน', 'หลัง', 'ผลต่าง'];
    const help = getEl('comparison-help').textContent;
    let report;

    function render() {
        report = null;
        feedback.textContent = '';
        charts.replaceChildren();
        rows.replaceChildren();
        content.hidden = png.disabled = pdf.disabled = true;
        if (before.value === after.value) {
            status.textContent = 'เลือกสถานการณ์ก่อนและหลังให้ต่างกัน';
            return;
        }
        if (!point.value) {
            status.textContent = 'ยังไม่มีแผนภาพ TMC ในสองชุดนี้';
            return;
        }
        const id = Number(point.value);
        const result = tmc.comparison(cases.get(before.value).get(id), cases.get(after.value).get(id), period.value);
        if (result.error) {
            status.textContent = result.error + ' จึงเปรียบเทียบไม่ได้';
            return;
        }
        const { rows: moves, charts: pictures } = result;
        const matched = moves.filter(row => row.delta != null);
        const excluded = moves.filter(row => row.excluded.some(Boolean)).length;
        const up = matched.filter(row => row.delta > 0).length, down = matched.filter(row => row.delta < 0).length;
        const summary = 'เทียบได้ ' + matched.length + ' จาก ' + moves.length + ' ทิศ';
        const changes = ['เพิ่ม ' + up, 'ลด ' + down, 'เท่าเดิม ' + (matched.length - up - down)];
        const omitted = 'ข้อมูลไม่ครบ ' + (moves.length - matched.length - excluded) + ' · ไม่นับ ' + excluded;
        status.textContent = [summary, ...changes, omitted].join(' · ');
        const titles = [before.value, after.value, 'คัน/ชม. (%)'];
        for (const [i, picture] of pictures.entries()) {
            const figure = L.DomUtil.create('figure', '', charts);
            const caption = L.DomUtil.create('figcaption', '', figure);
            L.DomUtil.create('small', '', caption).textContent = labels[i];
            L.DomUtil.create('strong', '', caption).textContent = titles[i];
            const circle = L.DomUtil.create('div', '', figure);
            circle.innerHTML = picture;
        }
        for (const move of moves) {
            const tr = rows.insertRow();
            const direction = L.DomUtil.create('th', '', tr);
            direction.scope = 'row';
            direction.textContent = move.direction;
            L.DomUtil.create('small', '', direction).textContent = move.name;
            for (const [i, volume] of move.values.entries()) {
                tr.insertCell().textContent = move.excluded[i] ? 'ไม่นับ' : volume?.toLocaleString('en-US') ?? 'ว่าง';
            }
            for (const value of [move.change, move.percent]) {
                const cell = tr.insertCell();
                cell.textContent = value ?? '–';
                if (move.color) cell.style.color = move.color;
            }
        }
        content.hidden = false;
        if (!matched.length) {
            feedback.textContent = 'เลือกจุดหรือช่วงเวลาที่มีข้อมูลตรงกันอย่างน้อยหนึ่งทิศ';
            return;
        }
        png.disabled = pdf.disabled = false;
        report = { id, pictures, titles, summary, changes, omitted, time: period.value,
            title: 'TMC ' + point.selectedOptions[0].textContent, period: period.selectedOptions[0].textContent };
    }

    function selectPair() {
        const old = Number(point.value);
        const a = cases.get(before.value), b = cases.get(after.value);
        const ids = [...new Set([...a.keys(), ...b.keys()])].sort((x, y) => x - y);
        point.replaceChildren(...ids.map(id => {
            const name = a.get(id)?.name || b.get(id)?.name;
            const note = !a.has(id) ? 'เฉพาะชุดหลัง' : !b.has(id) ? 'เฉพาะชุดก่อน' : '';
            return new Option([String(id).padStart(2, '0'), name, note].filter(Boolean).join(' · '), id);
        }));
        const selected = ids.includes(old) ? old : ids.find(id => a.has(id) && b.has(id));
        if (selected) point.value = selected;
        point.disabled = !ids.length;
        render();
    }
    before.onchange = after.onchange = selectPair;
    point.onchange = period.onchange = render;
    getEl('comparison-swap').onclick = () => {
        [before.value, after.value] = [after.value, before.value];
        selectPair();
    };
    getEl('case-compare').onclick = () => {
        const { active, scenarios } = study.serialize();
        const error = getEl('case-error');
        if (scenarios.length < 2) {
            error.textContent = 'ต้องมีอย่างน้อยสองสถานการณ์ กรอกชื่อชุดใหม่แล้วกดทำสำเนา';
            getEl('case-name').focus();
            return;
        }
        error.textContent = '';
        for (const { name, state } of scenarios) {
            const items = name === active ? tmc.serialize() : state?.tmc;
            const points = new Map();
            for (const raw of Array.isArray(items) ? items : []) {
                const item = tmc.normalize(raw);
                if (item && !points.has(item.id)) points.set(item.id, item);
            }
            cases.set(name, points);
        }
        for (const select of [before, after]) select.replaceChildren(...[...cases.keys()].map(name => new Option(name, name)));
        after.value = active === before.value ? scenarios[1].name : active;
        point.replaceChildren();
        getEl('comparison-paper').value = exportPaper.value.startsWith('a3') ? 'a3l' : 'a4l';
        selectPair();
        dialog.showModal();
        dialog.querySelector('.comparison-body').scrollTop = 0;
    };
    getEl('comparison-close').onclick = () => dialog.close();
    dialog.onclose = () => {
        report = null;
        cases.clear();
        charts.replaceChildren();
        rows.replaceChildren();
    };

    // Draw the exact preview SVGs at print resolution. Canvas handles Thai
    // labels using the document's loaded fonts, independently of the map.
    async function comparisonImage(job, asPdf) {
        await document.fonts.ready;
        const images = await Promise.all(job.pictures.map(async markup => {
            const img = new Image();
            img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(markup);
            await img.decode();
            return img;
        }));
        const canvas = document.createElement('canvas');
        canvas.width = 3000;
        canvas.height = 1650;
        const ctx = canvas.getContext('2d', { alpha: false });
        ctx.scale(2, 2);
        const searchRows = [];
        function text(value, x, y, size, color, width, align = 'center') {
            ctx.fillStyle = color;
            ctx.textAlign = align;
            ctx.font = '600 ' + size + 'px Sarabun, sans-serif';
            ctx.fillText(value, x, y, width);
            const actual = Math.min(width, ctx.measureText(value).width);
            const left = align === 'left' ? x : x - (align === 'right' ? actual : actual / 2);
            searchRows.push({ text: value, x: left * 2, y: y * 2, width: actual * 2, size: size * 2 });
        }
        const ink = '#132f48', muted = '#425d71';
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, 1500, 825);
        ctx.fillStyle = ink;
        ctx.fillRect(0, 0, 1500, 84);
        text(job.title, 40, 53, 30, '#fff', 990, 'left');
        text('ช่วง' + job.period + ' · ปริมาณฐาน (คัน/ชม.)', 1460, 52, 24, '#b8f4ec', 402, 'right');
        for (const [i, img] of images.entries()) {
            const x = 260 + i * 490;
            text(labels[i], x, 120, 20, muted, 450);
            text(job.titles[i], x, 155, 26, ink, 450);
            ctx.drawImage(img, x - 223, 172, 446, 446);
            if (asPdf) {
                const svg = charts.children[i]?.querySelector('svg');
                const bounds = svg?.getBoundingClientRect();
                if (bounds?.width) for (const node of svg.querySelectorAll('text')) {
                    const row = svgSearchRow(node, bounds, 892 / bounds.width, (x - 223) * 2, 344);
                    if (row) searchRows.push(row);
                }
            }
        }
        ctx.fillStyle = '#edf4f8';
        ctx.fillRect(32, 640, 1436, 75);
        text(job.summary, 57, 687, 23, ink, 355, 'left');
        job.changes.forEach((value, i) => text(value, 500 + i * 207, 687, 24, ['#b33e12', '#145db2', ink][i], 195));
        text(job.omitted, 1440, 687, 22, muted, 390, 'right');
        text(help, 750, 775, 21, muted, 1400);
        const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
        if (!blob) throw Error('ไม่สามารถสร้างภาพได้');
        return { blob, searchRows };
    }
    png.onclick = pdf.onclick = async event => {
        const job = report;
        if (!job) return;
        const asPdf = event.currentTarget === pdf;
        png.disabled = pdf.disabled = true;
        feedback.textContent = 'กำลังสร้างภาพ…';
        try {
            const { blob, searchRows } = await comparisonImage(job, asPdf);
            if (!dialog.open || report !== job) return;
            if (asPdf) await openComparisonPdf(blob, job.titles.slice(0, 2).join(' → ') + ' · ช่วง' + job.period, searchRows);
            else downloadBlob(blob, 'TMC-' + job.id + '-' + job.time + '-comparison.png');
            if (report === job) feedback.textContent = '';
        } catch (err) {
            if (report === job) feedback.textContent = 'ส่งออกไม่สำเร็จ กรุณาลองอีกครั้ง';
        } finally {
            if (report === job) png.disabled = pdf.disabled = false;
        }
    };
})();

// Wait until Leaflet has placed every overlay. Loading a project or a named
// view cancels this callback so its saved offsets are restored verbatim.
let zoomLayoutFrame;
map.on('zoomend', () => {
    cancelAnimationFrame(zoomLayoutFrame);
    const options = activeLayout();
    if (!options.autoZoom || study.busy || tmc.auditing || document.body.classList.contains('exporting')) return;
    zoomLayoutFrame = requestAnimationFrame(() => {
        if (options !== activeLayout() || !options.autoZoom || study.busy || tmc.placing || activeDrawHandler ||
            isAddingText || routingActive() || openInspector() || document.querySelector('dialog[open]') ||
            document.body.classList.contains('exporting') || (exportLayout && getEl('arrange-frame').disabled)) return;
        arrangeSurvey(!!exportLayout, !!exportLayout, null, true);
    });
});

// Screen-space layout. Only change offsets of features anchored in this
// frame. Prefer a free rectangle, then the least overlap, then short leaders.
function arrangeSurvey(framed, shrink = false, onlyId = null, onZoom = false) {
    cancelAnimationFrame(zoomLayoutFrame);
    if (!framed && !onZoom) closeSurveyTools();
    const prefs = activeLayout();
    if (onlyId == null && prefs.autoZoom == null) {
        prefs.autoZoom = true;
        syncLayoutOptions();
    }
    const paper = framed && exportPaper.value !== 'screen';
    const area = framed ? exportArea() : map.getContainer().getBoundingClientRect();
    const box = (x, y, w, h) => ({ x, y, w, h });
    const inside = p => inArea(area, p);
    const fits = r => r.x >= area.left + 5 && r.y >= area.top + 5 &&
        r.x + r.w <= area.right - 5 && r.y + r.h <= area.bottom - 5;
    function overlapArea(a, b, gap = 5) {
        const w = Math.min(b.x + b.w, a.x + a.w + gap) - Math.max(b.x, a.x - gap);
        const h = Math.min(b.y + b.h, a.y + a.h + gap) - Math.max(b.y, a.y - gap);
        return w > 0 && h > 0 ? w * h : 0;
    }
    const obstacles = [];
    const position = p => map.latLngToContainerPoint(p);
    const visible = markers.filter(m => map.hasLayer(m) && inside(position(m.getLatLng())));
    const rows = tmc.serialize();
    const inFrame = hiddenLayers.has('tmc') ? [] : rows.filter(d =>
        (onlyId == null || d.id === onlyId) && inside(position(d.point)));
    const targets = inFrame.filter(d => !d.layoutLocked).sort((a, b) => b.size - a.size);
    const bubbles = targets.filter(d => !prefs.lockManual || !d.positionLocked);
    const avoid = el => {
        const r = el?.getBoundingClientRect();
        if (r?.width && r.height) obstacles.push(box(r.left, r.top, r.width, r.height));
    };
    if (!hiddenLayers.has('tmc')) for (const d of rows) {
        const p = position(d.point);
        if (!targets.includes(d)) {
            const badge = p.add(d.badgeOffset || [0, 0]);
            obstacles.push(box(badge.x - 13, badge.y - 13, 26, 26));
        }
        if (!bubbles.includes(d)) {
            const origin = p.add(d.offset);
            obstacles.push(box(origin.x - d.size / 2, origin.y - d.size * 252 / 452, d.size, d.size * 478 / 452));
        }
    }
    if (paper) {
        exportFrame.querySelectorAll('.export-title-block,.export-north,.survey-legend,.leaflet-control-scale,.leaflet-control-attribution').forEach(avoid);
    } else {
        if (framed ? exportLegend.checked : legendVisible) avoid(legendControl.getContainer());
        if (!framed) {
            ['finder', 'header-actions', 'map-dock'].forEach(id => avoid(getEl(id)));
            avoid(document.querySelector('#map .leaflet-control-zoom'));
        }
        if (!framed || exportScale.checked) avoid(document.querySelector('#map .leaflet-control-scale'));
        avoid(document.querySelector('#map .leaflet-control-attribution'));
    }
    // Adding a single diagram must leave manual pin and label layouts intact.
    if (onlyId != null) for (const m of visible) {
        avoid(m.getElement());
        avoid(m.getElement()?.querySelector('.ph-map-pin'));
        if (areLabelsVisible) avoid(m.getTooltip()?.getElement());
    }
    const pins = onlyId == null ? visible : [];
    const showLabels = framed ? exportLabels.checked : areLabelsVisible;
    const fixedLabels = new Map();
    if (showLabels && prefs.lockManual) for (const m of pins) {
        if (labelLockedFor(m)) fixedLabels.set(m, m.getTooltip()?.getElement()?.getBoundingClientRect());
    }
    for (const m of pins) positionPin(m, [0, 0]);
    for (const [m, before] of fixedLabels) {
        const el = m.getTooltip()?.getElement();
        if (!before?.width) continue;
        // Switching to compact report symbols can change the tooltip margin.
        const after = el.getBoundingClientRect();
        if (before.left !== after.left || before.top !== after.top) {
            const [x, y] = labelOffsetFor(m);
            positionLabel(m, [x + before.left - after.left, y + before.top - after.top]);
        }
        avoid(el);
    }
    const symbols = targets.map(d => {
        const p = position(d.point);
        return { d, p, rect: box(p.x - 13, p.y - 13, 26, 26) };
    });
    for (const m of pins) {
        const r = m.getElement().getBoundingClientRect();
        symbols.push({ m, p: position(m.getLatLng()), rect: box(r.left, r.top, r.width, r.height) });
    }
    // Reserve the physical sites while packing the larger diagrams.
    const crowded = new Set(symbols.filter(s => !fits(s.rect) || obstacles.some(b => overlapArea(s.rect, b)) ||
        symbols.some(other => s !== other && overlapArea(s.rect, other.rect, 3))));
    const start = obstacles.length;
    for (const s of symbols) obstacles.push(s.rect);
    let conflicts = 0, moved = 0;
    function choose(candidates, p, corners = false, icon = null, neighbors = []) {
        let best, score = Infinity, bestOverlap = Infinity;
        for (const c of candidates) {
            c.rank ??= Math.hypot(c.x + c.w / 2 - p.x, c.y + c.h / 2 - p.y);
            if (corners) {
                c.rank += 2 * (Math.min(c.x - area.left, area.right - c.x - c.w) +
                    Math.min(c.y - area.top, area.bottom - c.y - c.h));
            }
        }
        candidates.sort((a, b) => a.rank - b.rank);
        for (const c of candidates) {
            if (c.rank >= score) break;
            if (!fits(c)) continue;
            let overlap = 0;
            for (const b of obstacles) overlap += overlapArea(c, b);
            // Prefer a clear leader. In a tight space, keeping the symbols
            // separate still matters more than keeping the whole line clear.
            let crossing = 0;
            const line = icon && !overlap && labelLeader(icon, c.x, c.y, c.w, c.h);
            if ((c.dx != null || line) && !overlap) {
                const x = line ? line.x1 : p.x, y = line ? line.y1 : p.y;
                const dx = line ? line.x2 - x : c.dx, dy = line ? line.y2 - y : c.dy;
                const length = Math.hypot(dx, dy);
                for (let t = line ? 4 : 8; t < length; t += 6) {
                    const dot = box(x + t * dx / length - 2, y + t * dy / length - 2, 4, 4);
                    if (obstacles.some(b => overlapArea(dot, b, 0))) { crossing = 240; break; }
                }
            }
            // Avoid parking a label just as close to a neighbouring pin.
            const ambiguous = !overlap && neighbors.some(b => b.icon !== icon && overlapArea(c, b, 14));
            const cost = overlap * 10000 + crossing + (ambiguous ? 24 : 0) + c.rank;
            if (cost < score) { score = cost; best = c; bestOverlap = overlap; }
            if (!overlap && !crossing && !ambiguous) break;
        }
        if (bestOverlap) conflicts++;
        if (best) { obstacles.push(best); moved++; }
        return best;
    }
    // Retry at a common, smaller size only when the requested layout
    // cannot fit. Preserve smaller custom sizes and commit a single undo step.
    const fixed = obstacles.length;
    const crowdedSites = new Set([...crowded].map(s => s.d).filter(Boolean));
    let resized = 0;
    function layout(cap, corners = false) {
        obstacles.length = fixed;
        moved = conflicts = 0;
        return bubbles.map(d => {
            const p = position(d.point), w = Math.min(d.size, cap), h = w * 478 / 452, dy = w * 252 / 452;
            const options = [];
            const xMax = area.right - w / 2 - 6, yMax = area.bottom - w / 2 - 6;
            // A short radial gap can leave no room for a badge and its pin.
            // Try the four outward positions first, then the full packing grid.
            if (!corners && crowdedSites.has(d)) {
                const gap = w / 2 + 76;
                for (const [x, y] of [[-gap, 0], [gap, 0], [0, -gap], [0, gap]]) {
                    const c = box(p.x + x - w / 2, p.y + y - dy, w, h);
                    c.rank = w / 2 + Math.min(c.x - area.left, area.right - c.x - w, c.y - area.top, area.bottom - c.y - h) / 10;
                    options.push(c);
                }
            }
            const step = Math.max(14, Math.round(Math.max(area.width, area.height) / 55));
            for (let col = area.left + w / 2 + 6; col < xMax + step; col += step) {
                const x = Math.round(Math.min(col, xMax) - p.x);
                for (let row = area.top + dy + 6; row < yMax + step; row += step) {
                    const y = Math.round(Math.min(row, yMax) - p.y);
                    if (Math.hypot(x, y) >= w / 2 + 52) options.push(box(p.x + x - w / 2, p.y + y - dy, w, h));
                }
            }
            const best = choose(options, p, corners);
            if (!best) return null;
            return { size: w, offset: [Math.round(best.x + w / 2 - p.x), Math.round(best.y + dy - p.y)] };
        });
    }
    if (bubbles.length) {
        let cap = bubbles[0].size, plan = layout(cap);
        while (shrink && conflicts) {
            // A nearest-first pass can trap the last icon behind two others.
            // Try leaving the centre free before reducing the drawing scale.
            if (bubbles.length > 1 && bubbles.length <= 24) {
                const previous = conflicts;
                const packed = layout(cap, true);
                if (!conflicts) { plan = packed; break; }
                if (cap <= 120) plan = conflicts < previous ? packed : layout(cap);
            }
            if (cap <= 120) break;
            cap = Math.max(120, Math.floor(cap * .87 / 10) * 10);
            plan = layout(cap);
        }
        // Uncross leaders by exchanging equal-size boxes. Swapping shortens
        // the two lines without moving any site or changing occupied space.
        const sites = bubbles.map(d => position(d.point));
        const offsetTo = (a, b) => sites[b].add(plan[b].offset).subtract(sites[a]);
        const length = p => Math.hypot(p.x, p.y);
        for (let pass = 0; pass < 3 && bubbles.length <= 80; pass++) {
            let changed = false;
            for (let i = 0; i < plan.length; i++) {
                const a = plan[i];
                if (!a) continue;
                for (let j = 0; j < i; j++) {
                    const b = plan[j];
                    if (!b || a.size !== b.size) continue;
                    const u = offsetTo(i, j), v = offsetTo(j, i);
                    if (Math.min(length(u), length(v)) < a.size / 2 + 52 ||
                        length(u) + length(v) >= Math.hypot(...a.offset) + Math.hypot(...b.offset) - .5) continue;
                    a.offset = [u.x, u.y];
                    b.offset = [v.x, v.y];
                    changed = true;
                }
            }
            if (!changed) break;
        }
        plan.forEach((item, index) => {
            if (!item) return;
            const d = bubbles[index];
            if (d.size !== item.size) resized++;
            Object.assign(d, item);
            delete d.positionLocked;
        });
    }

    // Replace temporary site reservations with the actual symbol footprints.
    // Leave room for a dot at each crowded site. Prefer moving a numbered
    // badge along its diagram's leader, keeping the other symbols close by.
    obstacles.splice(start, symbols.length);
    for (const s of symbols) {
        if (crowded.has(s)) {
            obstacles.push(box(s.p.x - 4, s.p.y - 4, 8, 8));
        } else {
            obstacles.push(s.rect);
            if (s.d) s.d.badgeOffset = undefined;
        }
    }
    for (const { m, d, rect, p } of crowded) {
        const options = [];
        const angle = d ? Math.atan2(d.offset[1], d.offset[0]) : 0;
        for (let radius = 24; radius <= 192; radius += 12) {
            for (let i = 0; i < 16; i++) {
                const theta = angle + i * Math.PI / 8;
                const dx = Math.round(radius * Math.cos(theta)), dy = Math.round(radius * Math.sin(theta));
                const option = box(rect.x + dx, rect.y + dy, rect.w, rect.h);
                option.dx = dx;
                option.dy = dy;
                option.rank = radius + (d ? 14 * (1 - Math.cos(theta - angle)) : 0);
                options.push(option);
            }
        }
        const best = choose(options, p);
        const offset = best ? [best.dx, best.dy] : [0, 0];
        if (m) positionPin(m, offset);
        else d.badgeOffset = offset;
    }
    if (targets.length) tmc.restore(rows, tmc.links);
    if (onlyId != null) return;
    if (showLabels) {
        const hidden = !areLabelsVisible;
        if (hidden) map.getContainer().classList.remove('labels-hidden');
        const neighbors = pins.map(m => {
            const icon = m.getElement().getBoundingClientRect();
            return { m, icon, ...box(icon.left, icon.top, icon.width, icon.height) };
        });
        const labels = neighbors.filter(({ m }) => !fixedLabels.has(m)).map(({ m, icon }) =>
            ({ m, icon, r: m.getTooltip()?.getElement()?.getBoundingClientRect() })).filter(item => item.r?.width);
        // Wide names have fewer usable slots. Keep short ones flexible.
        labels.sort((a, b) => b.r.width - a.r.width);
        for (const { m, r, icon } of labels) {
            const p = L.point(icon.left + icon.width / 2, icon.top + icon.height / 2);
            const options = [];
            for (let gap = 7; gap <= 187; gap += Math.max(12, r.height / 2)) {
                const rows = [p.y - r.height / 2, icon.top - gap - r.height, icon.bottom + gap];
                // A side slot one row above/below the icon can leave an
                // unobstructed diagonal when the nearest label blocks it.
                if (gap === 7) rows.push(p.y, p.y - r.height);
                else rows.push(icon.top - r.height, icon.bottom);
                for (const x of [icon.right + gap, icon.left - gap - r.width, p.x - r.width / 2]) {
                    for (const y of rows) {
                        const left = Math.max(area.left + 6, Math.min(area.right - r.width - 6, x));
                        const top = Math.max(area.top + 6, Math.min(area.bottom - r.height - 6, y));
                        const c = box(left, top, r.width, r.height);
                        // Rank the gap to the near edge so a long name can
                        // sit beside its own icon instead of over another one.
                        const dx = Math.max(icon.left - left - r.width, left - icon.right, 0);
                        const dy = Math.max(icon.top - top - r.height, top - icon.bottom, 0);
                        c.rank = Math.hypot(dx, dy) + (dy ? 2 : 0);
                        options.push(c);
                    }
                }
            }
            const best = choose(options, p, false, icon, neighbors);
            if (!best) continue;
            const [x, y] = labelOffsetFor(m) || [0, 0];
            setLabelLock(m, false);
            positionLabel(m, [Math.round(x + best.x - r.left), Math.round(y + best.y - r.top)]);
        }
        if (hidden) applyLabelVisibility();
    }
    if (!framed) {
        recordHistory();
        autosaveNow();
    }
    if (onZoom) return;
    const omitted = framed && !hiddenLayers.has('tmc') ? rows.length - inFrame.length : 0;
    const locked = fixedLabels.size + inFrame.length - bubbles.length;
    showToast('จัดแล้ว ' + moved + ' รายการ' + (resized ? ' · ย่อ ' + resized + ' วงให้พอดี' : '') +
        (locked ? ' · คงตำแหน่งที่ล็อก ' + locked + ' รายการ' : '') +
        (omitted ? ' · จุดนอกกรอบ ' + omitted + ' จุด' : '') +
        (conflicts ? ' · พื้นที่ไม่พอ ' + conflicts + ' รายการ ลองขยายกรอบหรือย่อวง' : '') +
        (crowded.size ? ' · เส้นชี้พิกัดจริง ซูมเข้าเพื่อตรวจพิกัด' : ''));
}
getEl('arrange-map').onclick = () => arrangeSurvey(false);
getEl('arrange-frame').onclick = () => arrangeSurvey(true, true);

// --- Restore last session and keep autosaving ---
async function startProject() {
    study.restore({});
    claimAutosave();
    await restoreAutosave();
    restoreBasemap();
    if (autosavePaused) pauseAutosave();
    applyLabelVisibility();
    updateEmptyState();
    recordHistory();
    autosaveNow();
    setInterval(autosaveNow, 2000);
}
startProject();
window.addEventListener('beforeunload', event => {
    autosaveNow();
    if (writingImage) {
        event.preventDefault();
        event.returnValue = true;
    }
});
