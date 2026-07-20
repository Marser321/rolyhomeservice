/* ==========================================================================
   pro-estimate.js — internal estimate builder for Roly (pro-estimate.html)
   --------------------------------------------------------------------------
   Same pure engine (estimate-engine.js) and rate card (estimate-config.js)
   as the public wizard, but built for Roly on-site:
     - an editable rate panel whose overrides live in THIS browser only
       (localStorage), deep-merged on top of the shipped defaults;
     - typed client info instead of a captured lead;
     - draft save / load / delete;
     - sequential EST-#### numbering;
     - the same branded print document (#estimateDocument + @media print).

   No backend, no auth: protection is the unlinked, noindexed URL only.
   Nothing here is uploaded; e-sign / deposits / payments stay in GHL.
   Inert unless #proEstimateApp exists.
   ========================================================================== */
document.addEventListener('DOMContentLoaded', () => {

    const app = document.getElementById('proEstimateApp');
    if (!app) return;

    const engine = window.RolyEstimateEngine;
    const DEFAULT_CONFIG = window.ROLY_ESTIMATE_CONFIG;
    if (!engine || !DEFAULT_CONFIG) {
        console.error('Pro estimate: engine/config did not load.');
        return;
    }

    const t = (key, fallback) => (window.rolyI18n ? window.rolyI18n.t(key, fallback) : fallback);
    const escapeHtml = (v) => String(v == null ? '' : v)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

    // ---- English fallbacks for JS-rendered strings (mirror estimate.js) -----
    const ROOM_LABELS = {
        bedroom: 'Bedroom', primary: 'Primary Suite', living: 'Living Room',
        dining: 'Dining Room', kitchen: 'Kitchen', bathroom: 'Bathroom',
        office: 'Office', hallway: 'Hallway', stairwell: 'Stairwell'
    };
    const INCLUSIONS = {
        'est.inc.protect': 'Floors, furniture & fixtures fully protected',
        'est.inc.spotPrep': 'Clean-down, nail-hole patching & spot caulking',
        'est.inc.twoCoats': 'Two full coats, sprayed or rolled to spec',
        'est.inc.superpaint': 'Sherwin-Williams SuperPaint',
        'est.inc.cleanup': 'Daily tidy-up & final walkthrough',
        'est.inc.warranty2': '2-year workmanship warranty',
        'est.inc.everythingEssential': 'Everything in Essential, plus:',
        'est.inc.fullSand': 'Full surface sanding for a smoother finish',
        'est.inc.caulkPass': 'Dedicated caulk & patch round on every wall',
        'est.inc.duration': 'Sherwin-Williams Duration — washable, richer finish',
        'est.inc.furniture': 'We move and cover the furniture',
        'est.inc.colorConsult': '30-minute color consultation',
        'est.inc.touchupKit': 'Labeled touch-up paint left with you',
        'est.inc.everythingSignature': 'Everything in Signature, plus:',
        'est.inc.deepPrep': 'Deep prep: priming, skim repairs, extra passes',
        'est.inc.drywallIncluded': 'Minor drywall repairs included (up to 2 hrs)',
        'est.inc.emerald': 'Sherwin-Williams Emerald — top-line durability',
        'est.inc.washIncluded': 'Exterior pressure wash included',
        'est.inc.warranty3': 'Extended 3-year workmanship warranty',
        'est.inc.checkin': 'One-year courtesy check-in visit'
    };
    const UNITS = {
        'sq ft': ['est.unit.sqft', 'sq ft'], 'ln ft': ['est.unit.lnft', 'ln ft'],
        'doors': ['est.unit.doors', 'doors'], 'fronts': ['est.unit.fronts', 'fronts'],
        'rooms': ['est.unit.rooms', 'rooms'], 'windows': ['est.unit.windows', 'windows'],
        'job': ['est.unit.job', 'job'], 'add-on': ['est.unit.addon', 'add-on']
    };
    const unitLabel = (u) => (UNITS[u] ? t(UNITS[u][0], UNITS[u][1]) : u);
    const roomLabel = (type) => t('est.room.' + type, ROOM_LABELS[type] || type);

    // ---- storage keys -------------------------------------------------------
    const RATES_KEY = 'roly-pro-rates';
    const DRAFTS_KEY = 'roly-pro-drafts';
    const SEQ_KEY = 'roly-pro-estimate-seq';
    const CURRENT_KEY = 'roly-pro-current';

    const readJSON = (key, fallback) => {
        try { const v = JSON.parse(localStorage.getItem(key)); return v == null ? fallback : v; }
        catch (e) { return fallback; }
    };
    const writeJSON = (key, value) => {
        try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* private mode */ }
    };

    // ---- effective config (defaults + saved overrides) ----------------------
    // Overrides are a flat map of dotted paths -> numbers, e.g.
    //   { "pricing.laborRatePerHour": 70, "tiers.1.laborMultiplier": 1.2 }
    let rateOverrides = readJSON(RATES_KEY, {});

    const deepClone = (obj) => JSON.parse(JSON.stringify(obj));
    const setPath = (obj, path, value) => {
        const parts = path.split('.');
        let node = obj;
        for (let i = 0; i < parts.length - 1; i++) {
            const key = parts[i];
            if (node[key] == null) return;
            node = node[key];
        }
        node[parts[parts.length - 1]] = value;
    };
    const getPath = (obj, path) => path.split('.').reduce((n, k) => (n == null ? undefined : n[k]), obj);

    const effectiveConfig = () => {
        const cfg = deepClone(DEFAULT_CONFIG);
        Object.keys(rateOverrides).forEach((path) => {
            const val = rateOverrides[path];
            if (val !== '' && val != null && !Number.isNaN(Number(val))) setPath(cfg, path, Number(val));
        });
        return cfg;
    };
    const money = (v) => engine.formatMoney(v, effectiveConfig());

    // ---- editable rate fields (curated high-impact knobs) -------------------
    const RATE_FIELDS = [
        { path: 'pricing.laborRatePerHour', label: 'Labor $/hour', step: 1 },
        { path: 'pricing.minimumJobPrice', label: 'Minimum job $', step: 25 },
        { path: 'pricing.rangeSpreadPct', label: 'Range spread (±, e.g. 0.12)', step: 0.01 },
        { path: 'pricing.materialsMarkupPct', label: 'Materials markup (e.g. 0.10)', step: 0.01 },
        { path: 'interior.productionRates.wallsSqftPerHour', label: 'Walls sq ft/hr', step: 5 },
        { path: 'interior.productionRates.ceilingsSqftPerHour', label: 'Ceilings sq ft/hr', step: 5 },
        { path: 'interior.productionRates.trimLnftPerHour', label: 'Trim ln ft/hr', step: 5 },
        { path: 'exterior.productionRates.sidingSqftPerHour', label: 'Siding sq ft/hr', step: 5 },
        { path: 'cabinets.hoursPerDoor', label: 'Cabinet hrs/door', step: 0.1 },
        { path: 'cabinets.hoursPerDrawer', label: 'Cabinet hrs/drawer', step: 0.1 },
        { path: 'tiers.0.laborMultiplier', label: 'Essential labor ×', step: 0.05 },
        { path: 'tiers.1.laborMultiplier', label: 'Signature labor ×', step: 0.05 },
        { path: 'tiers.2.laborMultiplier', label: 'Premium labor ×', step: 0.05 },
        { path: 'tiers.0.paintPerGallon.interior', label: 'Essential paint $/gal (int)', step: 1 },
        { path: 'tiers.1.paintPerGallon.interior', label: 'Signature paint $/gal (int)', step: 1 },
        { path: 'tiers.2.paintPerGallon.interior', label: 'Premium paint $/gal (int)', step: 1 }
    ];

    // ==========================================================================
    // STATE
    // ==========================================================================
    const defaultState = () => ({
        version: 1,
        estimateNumber: null,
        client: { name: '', phone: '', address: '', email: '', preparedBy: 'Roly' },
        services: [],
        interior: { rooms: [], condition: 'average' },
        exterior: { sizePreset: 'medium', approxSqft: null, measuredSidingSqft: null, stories: 'two', siding: 'vinyl', condition: 'weathered' },
        cabinets: { doors: 20, drawers: 8, condition: 'worn' },
        addOns: [],
        selectedTier: 'signature'
    });

    let state = readJSON(CURRENT_KEY, null) || defaultState();
    if (!state.version) state = defaultState();

    const saveCurrent = () => writeJSON(CURRENT_KEY, state);

    // engineState — the subset the engine reads (matches estimateState shape).
    const engineState = () => ({
        version: 1,
        services: state.services,
        interior: state.interior,
        exterior: state.exterior,
        cabinets: state.cabinets,
        addOns: state.addOns,
        selectedTier: state.selectedTier,
        zip: ''
    });

    // ==========================================================================
    // ELEMENTS
    // ==========================================================================
    const el = (id) => document.getElementById(id);
    const clientFields = {
        name: el('proClientName'), phone: el('proClientPhone'),
        address: el('proClientAddress'), email: el('proClientEmail'),
        preparedBy: el('proPreparedBy')
    };
    const roomRowsEl = el('proRoomRows');
    const tierCardsEl = el('proTierCards');
    const lineItemsEl = el('proLineItems');
    const ratesGridEl = el('proRatesGrid');
    const draftsListEl = el('proDraftsList');
    const docEl = document.getElementById('estimateDocument');
    const toastEl = el('proToast');

    const toast = (msg) => {
        toastEl.textContent = msg;
        toastEl.hidden = false;
        toastEl.classList.add('visible');
        setTimeout(() => { toastEl.classList.remove('visible'); }, 2600);
        setTimeout(() => { toastEl.hidden = true; }, 3000);
    };

    // ==========================================================================
    // RENDER — rooms
    // ==========================================================================
    const renderRoomRows = () => {
        if (!roomRowsEl) return;
        const cfg = effectiveConfig();
        const rows = state.interior.rooms;
        if (!rows.length) {
            roomRowsEl.innerHTML = '<p class="est-room-empty">' + escapeHtml(t('est.rooms.empty', 'No rooms yet — tap a room type above to add it.')) + '</p>';
            return;
        }
        roomRowsEl.innerHTML = rows.map((room, idx) => {
            const preset = cfg.interior.roomPresets[room.type];
            const dims = room.dims || { lengthFt: preset[room.size][0], widthFt: preset[room.size][1], heightFt: preset[room.size][2] };
            const surf = (key, fallbackKey, fallback) =>
                '<label class="est-surface-check"><input type="checkbox" data-prow="' + idx + '" data-prow-action="surface" data-value="' + key + '"' + (room.surfaces[key] ? ' checked' : '') + '> ' + escapeHtml(t(fallbackKey, fallback)) + '</label>';
            return (
                '<div class="pro-room-row" data-pro-room="' + idx + '">' +
                    '<div class="est-room-row-head">' +
                        '<strong>' + escapeHtml(roomLabel(room.type)) + '</strong>' +
                        '<div class="est-stepper-controls">' +
                            '<button type="button" class="est-stepper-btn" data-prow="' + idx + '" data-prow-action="count" data-dir="-1" aria-label="minus">&minus;</button>' +
                            '<span class="est-stepper-value">&times;' + room.count + '</span>' +
                            '<button type="button" class="est-stepper-btn" data-prow="' + idx + '" data-prow-action="count" data-dir="1" aria-label="plus">+</button>' +
                            '<button type="button" class="est-room-remove" data-prow="' + idx + '" data-prow-action="remove" aria-label="' + escapeHtml(t('est.rooms.remove', 'Remove room')) + '">&times;</button>' +
                        '</div>' +
                    '</div>' +
                    '<div class="pro-dims-row">' +
                        '<label>L <input class="form-control pro-dim" type="number" min="1" data-prow="' + idx + '" data-prow-action="dim" data-dim="lengthFt" value="' + dims.lengthFt + '"></label>' +
                        '<label>W <input class="form-control pro-dim" type="number" min="1" data-prow="' + idx + '" data-prow-action="dim" data-dim="widthFt" value="' + dims.widthFt + '"></label>' +
                        '<label>H <input class="form-control pro-dim" type="number" min="1" data-prow="' + idx + '" data-prow-action="dim" data-dim="heightFt" value="' + dims.heightFt + '"></label>' +
                    '</div>' +
                    '<div class="est-surface-checks">' +
                        surf('walls', 'est.surface.walls', 'Walls') +
                        surf('ceiling', 'est.surface.ceiling', 'Ceiling') +
                        surf('trim', 'est.surface.trim', 'Trim & baseboards') +
                        surf('doors', 'est.surface.doors', 'Doors') +
                    '</div>' +
                '</div>'
            );
        }).join('');
    };

    // ==========================================================================
    // RENDER — tier cards + line items
    // ==========================================================================
    const selectedTierOf = (totals) => totals.tiers.find((x) => x.id === state.selectedTier) || totals.tiers[1] || totals.tiers[0];

    const renderResults = () => {
        const cfg = effectiveConfig();
        const totals = engine.computeTierTotals(engineState(), cfg);

        if (totals.flags.empty) {
            tierCardsEl.innerHTML = '<p class="est-room-empty">' + escapeHtml(t('pro.results.empty', 'Add a service and scope to see the estimate.')) + '</p>';
            lineItemsEl.innerHTML = '';
            return;
        }

        tierCardsEl.innerHTML = '<div class="est-tier-grid">' + totals.tiers.map((tier) => {
            const isSel = tier.id === state.selectedTier;
            const days = t('est.card.days', 'about {min}–{max} days on site').replace('{min}', tier.days[0]).replace('{max}', tier.days[1]);
            const warranty = t('est.card.warranty', '{years}-year workmanship warranty').replace('{years}', tier.warrantyYears);
            return (
                '<article class="est-tier-card' + (isSel ? ' selected' : '') + (tier.badge ? ' est-tier-featured' : '') + '" data-pro-tier="' + tier.id + '" tabindex="0" role="radio" aria-checked="' + isSel + '">' +
                    (tier.badge ? '<span class="est-tier-ribbon">' + escapeHtml(t('est.badge.mostPopular', 'Most popular')) + '</span>' : '') +
                    '<h5 class="est-tier-name">' + escapeHtml(t(tier.nameKey, tier.nameFallback)) + '</h5>' +
                    '<p class="est-tier-price">' + money(tier.low) + ' – ' + money(tier.high) + '</p>' +
                    '<p class="est-tier-meta">' + escapeHtml(days) + '</p>' +
                    '<p class="est-tier-meta">' + escapeHtml(t(tier.paintLineKey, tier.paintLineFallback)) + ' · ' + escapeHtml(warranty) + '</p>' +
                    '<p class="est-tier-meta">' + Math.round(tier.laborHours) + ' hrs · ' + tier.paintGallons + ' gal' + '</p>' +
                    '<button type="button" class="btn btn-sm ' + (isSel ? 'btn-primary' : 'btn-outline') + '" data-pro-tier-select="' + tier.id + '">' +
                        escapeHtml(isSel ? t('est.card.selected', 'Selected ✓') : t('est.card.select', 'Select')) + '</button>' +
                '</article>'
            );
        }).join('') + '</div>';

        const tier = selectedTierOf(totals);
        const rows = tier.lineItems.map((item) => {
            let amount;
            if (item.total === null) {
                amount = item.included ? '<em>' + escapeHtml(t('est.li.included', 'Included')) + '</em>' : money(item.rangeLow) + ' – ' + money(item.rangeHigh);
            } else {
                amount = '~' + money(item.total);
            }
            const qty = item.unit === 'job' || item.unit === 'add-on' ? '—' : item.qty.toLocaleString('en-US') + ' ' + escapeHtml(unitLabel(item.unit));
            return '<tr><td>' + escapeHtml(t(item.labelKey, item.labelFallback)) + '</td><td>' + qty + '</td><td>' + amount + '</td></tr>';
        }).join('');
        lineItemsEl.innerHTML =
            '<thead><tr><th>' + escapeHtml(t('est.li.head.item', 'Work item')) + '</th><th>' + escapeHtml(t('est.li.head.qty', 'Approx. quantity')) + '</th><th>' + escapeHtml(t('est.li.head.amount', 'Planning amount')) + '</th></tr></thead>' +
            '<tbody>' + rows + '</tbody>' +
            '<tfoot><tr><td colspan="2"><strong>' + escapeHtml(t('est.li.total', 'Planning range')) + ' · ' + escapeHtml(t(tier.nameKey, tier.nameFallback)) + '</strong></td><td><strong>' + money(tier.low) + ' – ' + money(tier.high) + '</strong></td></tr></tfoot>';
    };

    // ==========================================================================
    // RENDER — editable rates
    // ==========================================================================
    const renderRates = () => {
        const cfg = effectiveConfig();
        ratesGridEl.innerHTML = RATE_FIELDS.map((f) => {
            const overridden = rateOverrides[f.path] !== undefined && rateOverrides[f.path] !== '';
            const value = getPath(cfg, f.path);
            return (
                '<div class="pro-rate-field' + (overridden ? ' is-overridden' : '') + '">' +
                    '<label>' + escapeHtml(f.label) + '</label>' +
                    '<input class="form-control" type="number" step="' + f.step + '" data-rate-path="' + f.path + '" value="' + value + '">' +
                '</div>'
            );
        }).join('');
        el('proRatesFlag').hidden = Object.keys(rateOverrides).length === 0;
    };

    // ==========================================================================
    // RENDER — drafts
    // ==========================================================================
    const renderDrafts = () => {
        const drafts = readJSON(DRAFTS_KEY, []);
        el('proDraftCount').textContent = drafts.length ? '(' + drafts.length + ')' : '';
        if (!drafts.length) {
            draftsListEl.innerHTML = '<p class="pro-hint">' + escapeHtml(t('pro.drafts.empty', 'No saved drafts yet.')) + '</p>';
            return;
        }
        draftsListEl.innerHTML = drafts.map((d) =>
            '<div class="pro-draft-row">' +
                '<div class="pro-draft-meta"><strong>' + escapeHtml(d.estimateNumber || '—') + '</strong> · ' + escapeHtml(d.client && d.client.name ? d.client.name : t('pro.drafts.noName', 'Unnamed')) + '<br><small>' + escapeHtml(d.updatedAt || '') + '</small></div>' +
                '<div class="pro-draft-actions">' +
                    '<button type="button" class="btn btn-outline btn-sm" data-draft-load="' + d.id + '" data-i18n="pro.drafts.load">Load</button>' +
                    '<button type="button" class="btn btn-outline btn-sm" data-draft-dup="' + d.id + '" data-i18n="pro.drafts.duplicate">Duplicate</button>' +
                    '<button type="button" class="btn btn-outline btn-sm pro-draft-del" data-draft-del="' + d.id + '" data-i18n="pro.drafts.delete">Delete</button>' +
                '</div>' +
            '</div>'
        ).join('');
    };

    // ==========================================================================
    // SYNC UI FROM STATE
    // ==========================================================================
    const syncScopeVisibility = () => {
        app.querySelectorAll('[data-pro-scope]').forEach((g) => {
            g.hidden = state.services.indexOf(g.getAttribute('data-pro-scope')) === -1;
        });
    };

    const syncUI = () => {
        // client
        Object.keys(clientFields).forEach((k) => { if (clientFields[k]) clientFields[k].value = state.client[k] || ''; });
        // services
        app.querySelectorAll('[data-pro-service]').forEach((chip) => {
            chip.classList.toggle('selected', state.services.indexOf(chip.getAttribute('data-pro-service')) !== -1);
        });
        // selects
        el('proIntCondition').value = state.interior.condition;
        el('proExtSize').value = state.exterior.sizePreset;
        el('proExtStories').value = state.exterior.stories;
        el('proExtSiding').value = state.exterior.siding;
        el('proExtCondition').value = state.exterior.condition;
        el('proExtSqft').value = state.exterior.measuredSidingSqft || '';
        el('proCabDoors').value = state.cabinets.doors;
        el('proCabDrawers').value = state.cabinets.drawers;
        el('proCabCondition').value = state.cabinets.condition;
        // add-ons
        app.querySelectorAll('[data-pro-addon]').forEach((box) => {
            box.checked = state.addOns.indexOf(box.getAttribute('data-pro-addon')) !== -1;
        });
        el('proEstNumber').textContent = state.estimateNumber || 'EST-—';
        syncScopeVisibility();
        renderRoomRows();
    };

    const renderAll = () => {
        renderRoomRows();
        renderResults();
        renderRates();
        renderDrafts();
        el('proEstNumber').textContent = state.estimateNumber || 'EST-—';
    };

    // ==========================================================================
    // ESTIMATE NUMBERING
    // ==========================================================================
    const nextEstimateNumber = () => {
        let seq = parseInt(localStorage.getItem(SEQ_KEY) || '0', 10) || 0;
        seq += 1;
        try { localStorage.setItem(SEQ_KEY, String(seq)); } catch (e) { /* private mode */ }
        return 'EST-' + String(seq).padStart(4, '0');
    };
    const ensureEstimateNumber = () => {
        if (!state.estimateNumber) {
            state.estimateNumber = nextEstimateNumber();
            saveCurrent();
            el('proEstNumber').textContent = state.estimateNumber;
        }
        return state.estimateNumber;
    };

    // ==========================================================================
    // PRINT DOCUMENT (pro variant — reuses #estimateDocument + @media print)
    // ==========================================================================
    const renderDocument = () => {
        const cfg = effectiveConfig();
        const totals = engine.computeTierTotals(engineState(), cfg);
        if (totals.flags.empty) { toast(t('pro.print.empty', 'Add scope before printing.')); return false; }
        const tier = selectedTierOf(totals);
        const estNo = ensureEstimateNumber();
        const dateText = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
        const m = totals.measurements;

        const summaryBits = [];
        if (state.services.indexOf('interior') !== -1 && m.totalRoomCount) {
            summaryBits.push(t('est.doc.sumInterior', 'Interior: {rooms} rooms · ~{sqft} sq ft of walls').replace('{rooms}', m.totalRoomCount).replace('{sqft}', Math.round(m.totalWallSqft).toLocaleString('en-US')));
        }
        if (state.services.indexOf('exterior') !== -1 && m.sidingSqft) {
            summaryBits.push(t('est.doc.sumExterior', 'Exterior: ~{sqft} sq ft of siding & trim').replace('{sqft}', Math.round(m.sidingSqft).toLocaleString('en-US')));
        }
        if (state.services.indexOf('cabinets') !== -1 && (m.cabinetDoors || m.cabinetDrawers)) {
            summaryBits.push(t('est.doc.sumCabinets', 'Cabinets: {doors} doors · {drawers} drawer fronts').replace('{doors}', m.cabinetDoors).replace('{drawers}', m.cabinetDrawers));
        }

        const lineRows = tier.lineItems.map((item) => {
            let amount;
            if (item.total === null) amount = item.included ? t('est.li.included', 'Included') : money(item.rangeLow) + ' – ' + money(item.rangeHigh);
            else amount = '~' + money(item.total);
            const qty = item.unit === 'job' || item.unit === 'add-on' ? '—' : item.qty.toLocaleString('en-US') + ' ' + unitLabel(item.unit);
            return '<tr class="est-doc-line-row"><td>' + escapeHtml(t(item.labelKey, item.labelFallback)) + '</td><td>' + escapeHtml(qty) + '</td><td>' + amount + '</td></tr>';
        }).join('');

        const tierCols = totals.tiers.map((entry) => {
            const isSel = entry.id === tier.id;
            return '<td class="' + (isSel ? 'est-doc-tier-selected' : '') + '"><strong>' + escapeHtml(t(entry.nameKey, entry.nameFallback)) + (isSel ? ' ✓' : '') + '</strong><br>' + money(entry.low) + ' – ' + money(entry.high) + '<br><small>' + escapeHtml(t(entry.paintLineKey, entry.paintLineFallback)) + '</small><br><small>' + escapeHtml(t('est.card.warranty', '{years}-year workmanship warranty').replace('{years}', entry.warrantyYears)) + '</small></td>';
        }).join('');

        const bullets = tier.inclusionKeys.map((key) => '<li>' + escapeHtml(t(key, INCLUSIONS[key] || key)) + '</li>').join('');

        const preparedFor = [state.client.name, state.client.address, state.client.phone, state.client.email].filter(Boolean).map(escapeHtml).join(' · ');

        docEl.innerHTML =
            '<div class="est-doc-header">' +
                '<div class="est-doc-brand"><img src="assets/brand/logo-roly-full.webp" alt="Roly Home Services" loading="lazy" decoding="async"><div><strong>Roly Home Services</strong><br><span>' + escapeHtml(t('common.logo.slogan', 'Your Property Best Friend')) + '</span><br><span>770-769-0008 · rolyhomeservices@gmail.com</span><br><span>rolyhomeservices.com · Tucker, Atlanta &amp; surrounding areas</span></div></div>' +
                '<div class="est-doc-meta"><h1>' + escapeHtml(t('est.doc.title', 'Planning Estimate')) + '</h1><span>' + escapeHtml(t('est.doc.ref', 'Reference')) + ': ' + escapeHtml(estNo) + '</span><br><span>' + escapeHtml(t('est.doc.date', 'Date')) + ': ' + escapeHtml(dateText) + '</span></div>' +
            '</div>' +
            (preparedFor ? '<p class="est-doc-prepared"><strong>' + escapeHtml(t('est.doc.preparedFor', 'Prepared for')) + ':</strong> ' + preparedFor + '</p>' : '') +
            '<p class="est-doc-prepared"><strong>' + escapeHtml(t('pro.doc.preparedBy', 'Prepared by')) + ':</strong> ' + escapeHtml(state.client.preparedBy || 'Roly') + ' — Roly Home Services</p>' +
            (summaryBits.length ? '<p class="est-doc-summary"><strong>' + escapeHtml(t('est.doc.scope', 'Project scope')) + ':</strong> ' + summaryBits.map(escapeHtml).join(' · ') + '</p>' : '') +
            '<h2>' + escapeHtml(t('est.doc.liTitle', 'Work breakdown')) + ' — ' + escapeHtml(t(tier.nameKey, tier.nameFallback)) + '</h2>' +
            '<table class="est-doc-lines"><thead><tr><th>' + escapeHtml(t('est.li.head.item', 'Work item')) + '</th><th>' + escapeHtml(t('est.li.head.qty', 'Approx. quantity')) + '</th><th>' + escapeHtml(t('est.li.head.amount', 'Planning amount')) + '</th></tr></thead><tbody>' + lineRows + '</tbody><tfoot><tr><td colspan="2"><strong>' + escapeHtml(t('est.li.total', 'Planning range')) + '</strong></td><td><strong>' + money(tier.low) + ' – ' + money(tier.high) + '</strong></td></tr></tfoot></table>' +
            '<h2>' + escapeHtml(t('est.doc.tiersTitle', 'Your three options')) + '</h2>' +
            '<table class="est-doc-tier-table"><tr>' + tierCols + '</tr></table>' +
            '<h2>' + escapeHtml(t('est.doc.included', 'What your selected package includes')) + '</h2>' +
            '<ul class="est-doc-list">' + bullets + '</ul>' +
            '<div class="est-doc-disclaimer"><p><strong>' + escapeHtml(t('estimate.s4.pill', 'Approximate')) + '.</strong> ' + escapeHtml(t('est.doc.disc1', 'This is a non-binding planning estimate based on typical Tucker & Atlanta homes, produced with the details you provided online. It is useful for budgeting and comparing scope levels — it is not a final quote.')) + '</p><p>' + escapeHtml(t('est.doc.disc2', 'Your exact price is confirmed after a free on-site review of surfaces, access, repairs, colors, and schedule. You approve the final number before any work starts.')) + '</p><p>' + escapeHtml(t('est.doc.disc3', 'Fully insured ($2M liability) · EPA Lead-Safe certified · Workmanship warranty on every job.')) + '</p></div>' +
            '<p class="est-doc-footer">Roly Home Services · ' + escapeHtml(t('common.logo.slogan', 'Your Property Best Friend')) + ' · 770-769-0008 · rolyhomeservices@gmail.com</p>';
        return true;
    };

    const printEstimate = () => {
        if (!renderDocument()) return;
        const prev = document.title;
        document.title = 'Roly-' + (state.estimateNumber || 'draft');
        const restore = () => { document.title = prev; window.removeEventListener('afterprint', restore); };
        window.addEventListener('afterprint', restore);
        window.print();
    };

    // ==========================================================================
    // EVENT WIRING
    // ==========================================================================
    // Client fields
    Object.keys(clientFields).forEach((k) => {
        if (!clientFields[k]) return;
        clientFields[k].addEventListener('input', () => { state.client[k] = clientFields[k].value; saveCurrent(); });
    });

    // Service chips
    app.querySelectorAll('[data-pro-service]').forEach((chip) => {
        chip.addEventListener('click', () => {
            const s = chip.getAttribute('data-pro-service');
            const i = state.services.indexOf(s);
            if (i === -1) {
                state.services.push(s);
                if (s === 'interior' && !state.interior.rooms.length) {
                    state.interior.rooms.push({ type: 'bedroom', size: 'M', count: 1, surfaces: { walls: true, ceiling: true, trim: true, doors: false }, dims: null });
                }
            } else {
                state.services.splice(i, 1);
            }
            saveCurrent();
            syncUI();
            renderResults();
        });
    });

    // Add room
    app.querySelectorAll('[data-pro-add-room]').forEach((chip) => {
        chip.addEventListener('click', () => {
            if (state.interior.rooms.length >= effectiveConfig().limits.maxRoomRows) { toast(t('pro.rooms.max', 'Room limit reached.')); return; }
            state.interior.rooms.push({ type: chip.getAttribute('data-pro-add-room'), size: 'M', count: 1, surfaces: { walls: true, ceiling: true, trim: true, doors: false }, dims: null });
            saveCurrent();
            renderRoomRows();
            renderResults();
        });
    });

    // Room row delegation (count, remove, surface, dims)
    if (roomRowsEl) {
        roomRowsEl.addEventListener('click', (e) => {
            const c = e.target.closest('[data-prow-action]');
            if (!c) return;
            const idx = parseInt(c.getAttribute('data-prow'), 10);
            const room = state.interior.rooms[idx];
            if (!room) return;
            const action = c.getAttribute('data-prow-action');
            if (action === 'remove') state.interior.rooms.splice(idx, 1);
            else if (action === 'count') room.count = Math.max(1, Math.min(effectiveConfig().limits.maxCountPerRow, room.count + parseInt(c.getAttribute('data-dir'), 10)));
            else if (action === 'surface') { room.surfaces[c.getAttribute('data-value')] = c.checked; saveCurrent(); renderResults(); return; }
            else return;
            saveCurrent();
            renderRoomRows();
            renderResults();
        });
        roomRowsEl.addEventListener('input', (e) => {
            const c = e.target.closest('[data-prow-action="dim"]');
            if (!c) return;
            const idx = parseInt(c.getAttribute('data-prow'), 10);
            const room = state.interior.rooms[idx];
            if (!room) return;
            const preset = effectiveConfig().interior.roomPresets[room.type];
            if (!room.dims) room.dims = { lengthFt: preset[room.size][0], widthFt: preset[room.size][1], heightFt: preset[room.size][2], doors: preset.doors, windows: 0 };
            room.dims[c.getAttribute('data-dim')] = Math.max(1, parseInt(c.value, 10) || 1);
            saveCurrent();
            renderResults();
        });
    }

    // Selects & numeric scope fields
    const bindSelect = (id, apply) => { const node = el(id); if (node) node.addEventListener('change', () => { apply(node.value); saveCurrent(); renderResults(); }); };
    bindSelect('proIntCondition', (v) => state.interior.condition = v);
    bindSelect('proExtSize', (v) => state.exterior.sizePreset = v);
    bindSelect('proExtStories', (v) => state.exterior.stories = v);
    bindSelect('proExtSiding', (v) => state.exterior.siding = v);
    bindSelect('proExtCondition', (v) => state.exterior.condition = v);
    bindSelect('proCabCondition', (v) => state.cabinets.condition = v);

    el('proExtSqft').addEventListener('input', (e) => {
        const n = parseInt(e.target.value, 10);
        state.exterior.measuredSidingSqft = Number.isFinite(n) && n > 0 ? n : null;
        saveCurrent(); renderResults();
    });
    el('proCabDoors').addEventListener('input', (e) => { state.cabinets.doors = Math.max(0, Math.min(80, parseInt(e.target.value, 10) || 0)); saveCurrent(); renderResults(); });
    el('proCabDrawers').addEventListener('input', (e) => { state.cabinets.drawers = Math.max(0, Math.min(40, parseInt(e.target.value, 10) || 0)); saveCurrent(); renderResults(); });

    // Add-ons
    app.querySelectorAll('[data-pro-addon]').forEach((box) => {
        box.addEventListener('change', () => {
            const key = box.getAttribute('data-pro-addon');
            const i = state.addOns.indexOf(key);
            if (box.checked && i === -1) state.addOns.push(key);
            if (!box.checked && i !== -1) state.addOns.splice(i, 1);
            saveCurrent(); renderResults();
        });
    });

    // Tier selection
    tierCardsEl.addEventListener('click', (e) => {
        const card = e.target.closest('[data-pro-tier]');
        if (!card) return;
        state.selectedTier = card.getAttribute('data-pro-tier');
        saveCurrent(); renderResults();
    });

    // Rates edits
    ratesGridEl.addEventListener('input', (e) => {
        const input = e.target.closest('[data-rate-path]');
        if (!input) return;
        const path = input.getAttribute('data-rate-path');
        if (input.value === '') delete rateOverrides[path];
        else rateOverrides[path] = Number(input.value);
        // Live preview (not persisted until Save) — recompute results/rooms.
        renderResults();
        renderRoomRows();
        el('proRatesFlag').hidden = Object.keys(rateOverrides).length === 0;
    });
    el('proRatesSaveBtn').addEventListener('click', () => { writeJSON(RATES_KEY, rateOverrides); toast(t('pro.rates.saved', 'Rates saved to this browser.')); renderRates(); });
    el('proRatesResetBtn').addEventListener('click', () => {
        rateOverrides = {};
        writeJSON(RATES_KEY, rateOverrides);
        renderAll();
        toast(t('pro.rates.reset', 'Rates reset to defaults.'));
    });
    el('proRatesExportBtn').addEventListener('click', () => {
        const ta = el('proRatesJson');
        ta.hidden = false;
        ta.value = JSON.stringify(rateOverrides, null, 2);
        ta.focus(); ta.select();
    });
    el('proRatesImportBtn').addEventListener('click', () => {
        const ta = el('proRatesJson');
        if (ta.hidden) { ta.hidden = false; ta.value = ta.value || '{\n\n}'; ta.focus(); return; }
        try {
            const parsed = JSON.parse(ta.value);
            if (parsed && typeof parsed === 'object') {
                rateOverrides = parsed;
                writeJSON(RATES_KEY, rateOverrides);
                renderAll();
                toast(t('pro.rates.imported', 'Rates imported.'));
            }
        } catch (err) { toast(t('pro.rates.badJson', 'Could not parse that JSON.')); }
    });

    // Drafts
    const stamp = () => {
        const d = new Date();
        const pad = (n) => String(n).padStart(2, '0');
        return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
    };
    el('proSaveDraftBtn').addEventListener('click', () => {
        ensureEstimateNumber();
        const drafts = readJSON(DRAFTS_KEY, []);
        const snapshot = deepClone(state);
        snapshot.updatedAt = stamp();
        const existingIdx = drafts.findIndex((d) => d.id === state._draftId);
        if (existingIdx !== -1) {
            snapshot.id = state._draftId;
            drafts[existingIdx] = snapshot;
        } else {
            snapshot.id = 'd' + (parseInt(localStorage.getItem(SEQ_KEY) || '0', 10)) + '-' + state.estimateNumber;
            state._draftId = snapshot.id;
            drafts.unshift(snapshot);
        }
        writeJSON(DRAFTS_KEY, drafts);
        saveCurrent();
        renderDrafts();
        toast(t('pro.drafts.saved', 'Draft saved.'));
    });

    if (draftsListEl) {
        draftsListEl.addEventListener('click', (e) => {
            const loadBtn = e.target.closest('[data-draft-load]');
            const dupBtn = e.target.closest('[data-draft-dup]');
            const delBtn = e.target.closest('[data-draft-del]');
            const drafts = readJSON(DRAFTS_KEY, []);
            if (loadBtn) {
                const d = drafts.find((x) => x.id === loadBtn.getAttribute('data-draft-load'));
                if (d) { state = deepClone(d); state._draftId = d.id; saveCurrent(); syncUI(); renderAll(); toast(t('pro.drafts.loaded', 'Draft loaded.')); }
            } else if (dupBtn) {
                const d = drafts.find((x) => x.id === dupBtn.getAttribute('data-draft-dup'));
                if (d) { state = deepClone(d); state._draftId = null; state.estimateNumber = nextEstimateNumber(); saveCurrent(); syncUI(); renderAll(); toast(t('pro.drafts.duplicated', 'Duplicated as ' + state.estimateNumber)); }
            } else if (delBtn) {
                const id = delBtn.getAttribute('data-draft-del');
                writeJSON(DRAFTS_KEY, drafts.filter((x) => x.id !== id));
                if (state._draftId === id) state._draftId = null;
                renderDrafts();
                toast(t('pro.drafts.deleted', 'Draft deleted.'));
            }
        });
    }

    // Toolbar
    el('proNewBtn').addEventListener('click', () => {
        state = defaultState();
        saveCurrent();
        syncUI();
        renderAll();
        toast(t('pro.new.done', 'Started a new estimate.'));
    });
    el('proPrintBtn').addEventListener('click', printEstimate);
    el('proLogCrmBtn').addEventListener('click', () => {
        const cfg = effectiveConfig();
        const totals = engine.computeTierTotals(engineState(), cfg);
        if (totals.flags.empty) { toast(t('pro.print.empty', 'Add scope before printing.')); return; }
        const tier = selectedTierOf(totals);
        ensureEstimateNumber();
        const payload = {
            estimateTool: 'pro-estimate-v1',
            estimateNumber: state.estimateNumber,
            configVersion: cfg.meta.version,
            customRates: Object.keys(rateOverrides).length ? rateOverrides : null,
            client: state.client,
            selectedTier: tier.id,
            tierPricing: totals.tiers.reduce((acc, x) => { acc[x.id] = { low: x.low, high: x.high }; return acc; }, {}),
            estimateRangeLow: tier.low, estimateRangeHigh: tier.high,
            lineItems: tier.lineItems.map((i) => ({ key: i.key, label: i.labelFallback, qty: i.qty, unit: i.unit, total: i.total })),
            estimateState: totals.estimateStateNormalized,
            tags: ['Pro-Estimate', 'Tier-' + tier.id.charAt(0).toUpperCase() + tier.id.slice(1)],
            source: 'pro-tool', submittedAt: new Date().toISOString()
        };
        if (cfg.ghlWebhookUrl) {
            fetch(cfg.ghlWebhookUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
                .then(() => toast(t('pro.crm.sent', 'Logged to CRM.')))
                .catch(() => toast(t('pro.crm.failed', 'CRM POST failed — see console.')));
        } else {
            console.log('GHL_WEBHOOK_URL not set — pro estimate payload:', payload);
            toast(t('pro.crm.stub', 'Webhook not set — payload logged to console.'));
        }
    });

    // Language switch re-render
    document.addEventListener('roly:langchange', renderAll);

    // ==========================================================================
    // INIT
    // ==========================================================================
    syncUI();
    renderAll();
});
