/* ==========================================================================
   estimate.js — instant-estimate wizard UI (estimate.html only)
   --------------------------------------------------------------------------
   Renders the 5-step wizard, feeds user taps into the pure engine
   (estimate-engine.js) with the client-editable rate card
   (estimate-config.js), renders Good/Better/Best tier cards + line items,
   captures the lead (GoHighLevel webhook stub, same pattern as app.js),
   and fills the print-only #estimateDocument for the "Download PDF" flow.

   Inert on every other page: bails out unless #estimateWizard exists.
   ========================================================================== */
document.addEventListener('DOMContentLoaded', () => {

    const wizard = document.getElementById('estimateWizard');
    if (!wizard) return;

    const config = window.ROLY_ESTIMATE_CONFIG;
    const engine = window.RolyEstimateEngine;
    if (!config || !engine) {
        console.error('Estimate wizard: estimate-config.js / estimate-engine.js did not load.');
        return;
    }

    // i18n helper — same contract as app.js. i18n/i18n.js defines
    // window.rolyI18n at parse time, before DOMContentLoaded fires.
    const t = (key, fallback) => (window.rolyI18n ? window.rolyI18n.t(key, fallback) : fallback);
    const money = (value) => engine.formatMoney(value, config);
    const escapeHtml = (value) => String(value == null ? '' : value)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

    if (!config.meta.approvedByOwner) {
        console.warn('Estimator using placeholder rates — pending Roly\'s approval (estimate-config.js).');
    }

    // ---- English fallbacks for JS-rendered strings --------------------------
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
    const unitLabel = (unit) => (UNITS[unit] ? t(UNITS[unit][0], UNITS[unit][1]) : unit);
    const roomLabel = (type) => t('est.room.' + type, ROOM_LABELS[type] || type);

    // ==========================================================================
    // STATE — one serializable object; persisted so visitors can come back.
    // ==========================================================================
    const STORAGE_KEY = 'roly-estimate-state-v1';

    const defaultState = () => ({
        version: 1,
        services: [],
        interior: { rooms: [], condition: 'average' },
        exterior: { sizePreset: 'medium', approxSqft: null, measuredSidingSqft: null, stories: 'two', siding: 'vinyl', condition: 'weathered' },
        cabinets: { doors: 20, drawers: 8, condition: 'worn' },
        addOns: [],
        selectedTier: 'signature',
        zip: '',
        contact: { fullName: '', phone: '', email: '', preferredContact: 'text' },
        uiStep: 1
    });

    let state = defaultState();
    let restored = false;
    try {
        const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
        if (saved && saved.version === 1 && Array.isArray(saved.services)) {
            state = Object.assign(defaultState(), saved);
            restored = saved.services.length > 0 || (saved.interior && saved.interior.rooms.length > 0);
        }
    } catch (e) { /* corrupted or private mode — start fresh */ }

    const save = () => {
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) { /* private mode */ }
    };

    let currentStep = 1;
    const totalSteps = 5;
    let estimateId = null;
    let lastTotals = null;
    let logoWarmed = false;

    // ==========================================================================
    // ELEMENTS
    // ==========================================================================
    const slides = Array.from(wizard.querySelectorAll('[data-est-step]'));
    const stepNodes = Array.from(wizard.querySelectorAll('.est-steps-tracker .step-node'));
    const slidesWrapper = document.getElementById('estSlidesWrapper');
    const actionsBar = document.getElementById('estActionsBar');
    const prevBtn = document.getElementById('estPrevBtn');
    const nextBtn = document.getElementById('estNextBtn');
    const tracker = document.getElementById('estStepsTracker');
    const successCard = document.getElementById('estimateSuccessCard');
    const roomRowsEl = document.getElementById('estRoomRows');
    const tierCardsEl = document.getElementById('estTierCards');
    const lineItemsEl = document.getElementById('estLineItems');
    const stickyEl = document.getElementById('estStickyRange');
    const stickyValueEl = document.getElementById('estStickyValue');
    const consentNotice = wizard.querySelector('.form-consent-notice');
    const docEl = document.getElementById('estimateDocument');

    const fields = {
        name: document.getElementById('estClientName'),
        phone: document.getElementById('estClientPhone'),
        email: document.getElementById('estClientEmail'),
        zip: document.getElementById('estZip')
    };
    const zipNote = document.getElementById('estZipNote');

    // ==========================================================================
    // COMPUTE + SHARED HELPERS
    // ==========================================================================
    const compute = () => {
        lastTotals = engine.computeTierTotals(state, config);
        return lastTotals;
    };
    const selectedTier = (totals) => totals.tiers.find((tier) => tier.id === state.selectedTier) || totals.tiers[1] || totals.tiers[0];

    const clearFieldError = (field) => {
        if (!field) return;
        field.removeAttribute('aria-invalid');
        const error = document.getElementById(field.id + '-error');
        if (error) error.remove();
    };

    const setFieldError = (field, message) => {
        if (!field) return;
        clearFieldError(field);
        field.setAttribute('aria-invalid', 'true');
        const error = document.createElement('p');
        error.className = 'field-error';
        error.id = field.id + '-error';
        error.textContent = message;
        field.insertAdjacentElement('afterend', error);
    };

    const setSlideError = (step, message) => {
        const slide = slides[step - 1];
        if (!slide) return;
        let error = slide.querySelector('.slide-error');
        if (!error) {
            error = document.createElement('p');
            error.className = 'slide-error';
            const title = slide.querySelector('.form-slide-title');
            if (title) title.insertAdjacentElement('afterend', error);
            else slide.prepend(error);
        }
        error.textContent = message;
    };

    const clearSlideError = (step) => {
        const error = slides[step - 1] && slides[step - 1].querySelector('.slide-error');
        if (error) error.remove();
    };

    const triggerShake = (fieldToFocus, message) => {
        wizard.classList.remove('shake');
        void wizard.offsetWidth;
        wizard.classList.add('shake');
        if (fieldToFocus) {
            if (message) setFieldError(fieldToFocus, message);
            fieldToFocus.focus();
        }
        setTimeout(() => wizard.classList.remove('shake'), 500);
    };

    // ==========================================================================
    // RENDER — room rows
    // ==========================================================================
    const renderRoomRows = () => {
        if (!roomRowsEl) return;
        const rows = state.interior.rooms;
        if (!rows.length) {
            roomRowsEl.innerHTML = '<p class="est-room-empty">' + escapeHtml(t('est.rooms.empty', 'No rooms yet — tap a room type above to add it.')) + '</p>';
            return;
        }
        roomRowsEl.innerHTML = rows.map((room, idx) => {
            const preset = config.interior.roomPresets[room.type];
            const sizeChips = ['S', 'M', 'L'].map((size) => {
                const dims = preset[size];
                return '<button type="button" class="est-chip est-chip-size' + (room.size === size ? ' selected' : '') + '" data-row="' + idx + '" data-row-action="size" data-value="' + size + '">' +
                    size + '<small>~' + dims[0] + '×' + dims[1] + '</small></button>';
            }).join('');
            const surf = (key, labelKey, fallback) =>
                '<label class="est-surface-check"><input type="checkbox" data-row="' + idx + '" data-row-action="surface" data-value="' + key + '"' + (room.surfaces[key] ? ' checked' : '') + '> ' + escapeHtml(t(labelKey, fallback)) + '</label>';
            return (
                '<div class="est-room-row" data-room-row="' + idx + '">' +
                    '<div class="est-room-row-head">' +
                        '<strong>' + escapeHtml(roomLabel(room.type)) + '</strong>' +
                        '<button type="button" class="est-room-remove" data-row="' + idx + '" data-row-action="remove" aria-label="' + escapeHtml(t('est.rooms.remove', 'Remove room')) + '">&times;</button>' +
                    '</div>' +
                    '<div class="est-room-row-body">' +
                        '<div class="est-chip-row est-size-row" role="group">' + sizeChips + '</div>' +
                        '<div class="est-stepper-controls est-room-count">' +
                            '<button type="button" class="est-stepper-btn" data-row="' + idx + '" data-row-action="count" data-dir="-1" aria-label="' + escapeHtml(t('est.rooms.fewer', 'Fewer rooms like this')) + '">&minus;</button>' +
                            '<span class="est-stepper-value">&times;' + room.count + '</span>' +
                            '<button type="button" class="est-stepper-btn" data-row="' + idx + '" data-row-action="count" data-dir="1" aria-label="' + escapeHtml(t('est.rooms.more', 'More rooms like this')) + '">+</button>' +
                        '</div>' +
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
    // RENDER — tier cards + line items + sticky range
    // ==========================================================================
    const renderTierCards = () => {
        if (!tierCardsEl) return;
        const totals = compute();

        if (totals.flags.empty) {
            tierCardsEl.innerHTML = '<p class="est-room-empty">' + escapeHtml(t('est.results.empty', 'Add at least one room or surface in step 2 to see your range.')) + '</p>';
            renderLineItems();
            return;
        }

        const notes = [];
        if (!config.meta.approvedByOwner) {
            notes.push('<span class="est-note-pill">' + escapeHtml(t('est.results.prelim', 'Preliminary rates')) + '</span>');
        }
        if (totals.flags.cappedInputs) {
            notes.push('<span class="est-note-pill est-note-warn">' + escapeHtml(t('est.results.capped', 'Big project — ranges this size really need a walkthrough.')) + '</span>');
        }

        tierCardsEl.innerHTML =
            (notes.length ? '<div class="est-note-row">' + notes.join('') + '</div>' : '') +
            '<div class="est-tier-grid">' +
            totals.tiers.map((tier) => {
                const isSelected = tier.id === state.selectedTier;
                const bullets = tier.inclusionKeys.map((key) =>
                    '<li>' + escapeHtml(t(key, INCLUSIONS[key] || key)) + '</li>').join('');
                const days = t('est.card.days', 'about {min}–{max} days on site')
                    .replace('{min}', tier.days[0]).replace('{max}', tier.days[1]);
                const warranty = t('est.card.warranty', '{years}-year workmanship warranty')
                    .replace('{years}', tier.warrantyYears);
                return (
                    '<article class="est-tier-card' + (isSelected ? ' selected' : '') + (tier.badge ? ' est-tier-featured' : '') + '" data-est-tier="' + tier.id + '" tabindex="0" role="radio" aria-checked="' + isSelected + '">' +
                        (tier.badge ? '<span class="est-tier-ribbon">' + escapeHtml(t('est.badge.mostPopular', 'Most popular')) + '</span>' : '') +
                        '<h5 class="est-tier-name">' + escapeHtml(t(tier.nameKey, tier.nameFallback)) + '</h5>' +
                        '<p class="est-tier-tagline">' + escapeHtml(t(tier.taglineKey, tier.taglineFallback)) + '</p>' +
                        '<p class="est-tier-price">' + money(tier.low) + ' – ' + money(tier.high) + '</p>' +
                        '<p class="est-tier-meta">' + escapeHtml(days) + '</p>' +
                        '<p class="est-tier-meta est-tier-paint">' + escapeHtml(t(tier.paintLineKey, tier.paintLineFallback)) + ' · ' + escapeHtml(warranty) + '</p>' +
                        '<ul class="est-tier-list">' + bullets + '</ul>' +
                        '<button type="button" class="btn btn-sm ' + (isSelected ? 'btn-primary' : 'btn-outline') + ' est-tier-select" data-est-tier-select="' + tier.id + '">' +
                            escapeHtml(isSelected ? t('est.card.selected', 'Selected ✓') : t('est.card.select', 'Select')) +
                        '</button>' +
                    '</article>'
                );
            }).join('') +
            '</div>';

        centerFeaturedTier();
        renderLineItems();
    };

    // Mobile: the tier row scroll-snaps — start centered on the featured
    // (Signature) card so the anchor tier is what the visitor sees first.
    // Only effective while the results slide is visible (widths are 0 when
    // the slide is display:none, so applyChrome re-runs it on arrival).
    const centerFeaturedTier = () => {
        const grid = tierCardsEl && tierCardsEl.querySelector('.est-tier-grid');
        const featured = grid && grid.querySelector('.est-tier-featured');
        if (grid && featured && grid.scrollWidth > grid.clientWidth) {
            grid.scrollLeft = featured.offsetLeft - (grid.clientWidth - featured.clientWidth) / 2;
        }
    };

    const renderLineItems = () => {
        if (!lineItemsEl) return;
        const totals = lastTotals || compute();
        if (totals.flags.empty) { lineItemsEl.innerHTML = ''; return; }
        const tier = selectedTier(totals);

        const rows = tier.lineItems.map((item) => {
            let amount;
            if (item.total === null) {
                amount = item.included
                    ? '<em>' + escapeHtml(t('est.li.included', 'Included')) + '</em>'
                    : money(item.rangeLow) + ' – ' + money(item.rangeHigh);
            } else {
                amount = '~' + money(item.total);
            }
            const qty = item.unit === 'job' || item.unit === 'add-on'
                ? '—'
                : item.qty.toLocaleString('en-US') + ' ' + escapeHtml(unitLabel(item.unit));
            return '<tr><td>' + escapeHtml(t(item.labelKey, item.labelFallback)) + '</td><td>' + qty + '</td><td>' + amount + '</td></tr>';
        }).join('');

        lineItemsEl.innerHTML =
            '<thead><tr>' +
                '<th>' + escapeHtml(t('est.li.head.item', 'Work item')) + '</th>' +
                '<th>' + escapeHtml(t('est.li.head.qty', 'Approx. quantity')) + '</th>' +
                '<th>' + escapeHtml(t('est.li.head.amount', 'Planning amount')) + '</th>' +
            '</tr></thead>' +
            '<tbody>' + rows + '</tbody>' +
            '<tfoot><tr>' +
                '<td colspan="2">' + escapeHtml(t('est.li.total', 'Planning range')) + ' · ' + escapeHtml(t(tier.nameKey, tier.nameFallback)) + '</td>' +
                '<td><strong>' + money(tier.low) + ' – ' + money(tier.high) + '</strong></td>' +
            '</tr></tfoot>';
    };

    const renderSticky = () => {
        if (!stickyEl) return;
        const totals = compute(); // always fresh — the engine is pure and cheap
        const show = currentStep >= 2 && currentStep <= 4 && !totals.flags.empty
            && successCard.style.display !== 'block';
        if (!show) { stickyEl.hidden = true; return; }
        const tier = selectedTier(totals);
        stickyValueEl.textContent = money(tier.low) + ' – ' + money(tier.high);
        stickyEl.hidden = false;
    };

    const renderAddOnRanges = () => {
        Object.keys(config.addOns).forEach((key) => {
            const el = wizard.querySelector('[data-est-addon-range="' + key + '"]');
            if (!el) return;
            const addOn = config.addOns[key];
            let text = '+ ' + money(addOn.low) + '–' + money(addOn.high);
            if (addOn.includedInTierForExterior && state.services.indexOf('exterior') !== -1) {
                text += ' · ' + t('est.addon.premiumIncluded', 'Included free in Premium Shield');
            }
            el.textContent = text;
        });
    };

    const renderAll = () => {
        renderRoomRows();
        renderAddOnRanges();
        renderTierCards();
        renderSticky();
    };

    // ==========================================================================
    // SCOPE VISIBILITY + UI SYNC
    // ==========================================================================
    const syncScopeVisibility = () => {
        wizard.querySelectorAll('[data-est-scope]').forEach((group) => {
            group.hidden = state.services.indexOf(group.getAttribute('data-est-scope')) === -1;
        });
        wizard.querySelectorAll('[data-est-cond]').forEach((group) => {
            group.hidden = state.services.indexOf(group.getAttribute('data-est-cond')) === -1;
        });
    };

    const chipGroupValue = {
        extSize: () => state.exterior.sizePreset,
        extStories: () => state.exterior.stories,
        extSiding: () => state.exterior.siding,
        condInterior: () => state.interior.condition,
        condExterior: () => state.exterior.condition,
        condCabinets: () => state.cabinets.condition,
        contactMethod: () => state.contact.preferredContact
    };

    const syncUIFromState = () => {
        wizard.querySelectorAll('[data-est-service]').forEach((box) => {
            const on = state.services.indexOf(box.getAttribute('data-est-service')) !== -1;
            box.classList.toggle('selected', on);
            box.setAttribute('aria-checked', String(on));
        });
        Object.keys(chipGroupValue).forEach((group) => {
            const value = chipGroupValue[group]();
            wizard.querySelectorAll('[data-est-chips="' + group + '"] .est-chip').forEach((chip) => {
                chip.classList.toggle('selected', chip.getAttribute('data-value') === value);
            });
        });
        wizard.querySelectorAll('[data-est-addon]').forEach((box) => {
            box.checked = state.addOns.indexOf(box.getAttribute('data-est-addon')) !== -1;
        });
        const doorsEl = wizard.querySelector('[data-est-stepper-value="doors"]');
        const drawersEl = wizard.querySelector('[data-est-stepper-value="drawers"]');
        if (doorsEl) doorsEl.textContent = state.cabinets.doors;
        if (drawersEl) drawersEl.textContent = state.cabinets.drawers;
        const sqftInput = document.getElementById('estExtSqft');
        const sqftGroup = document.getElementById('estExtSqftGroup');
        if (sqftInput && state.exterior.approxSqft) {
            sqftInput.value = state.exterior.approxSqft;
            if (sqftGroup) sqftGroup.hidden = false;
        }
        if (fields.name) fields.name.value = state.contact.fullName || '';
        if (fields.phone) fields.phone.value = state.contact.phone || '';
        if (fields.email) fields.email.value = state.contact.email || '';
        if (fields.zip) fields.zip.value = state.zip || '';
        syncScopeVisibility();
    };

    // ==========================================================================
    // STEP NAVIGATION
    // ==========================================================================
    let isStepAnimating = false;

    const applyChrome = (step) => {
        prevBtn.style.visibility = step === 1 ? 'hidden' : 'visible';
        if (step === 5) {
            nextBtn.innerHTML = escapeHtml(t('est.cta.submit', 'Get My Written Estimate')) +
                ' <svg style="width: 18px; height:18px;" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"></path></svg>';
            nextBtn.style.backgroundColor = 'var(--color-orange)';
        } else if (step === 4) {
            nextBtn.innerHTML = escapeHtml(t('est.cta.lock', 'Lock In My Exact Quote')) +
                ' <svg style="width:16px; height:16px;" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M9 5l7 7-7 7"></path></svg>';
            nextBtn.style.backgroundColor = 'var(--color-orange)';
        } else {
            nextBtn.innerHTML = escapeHtml(t('common.form.next', 'Next Step')) +
                ' <svg style="width:16px; height:16px;" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M9 5l7 7-7 7"></path></svg>';
            nextBtn.style.backgroundColor = 'var(--surface-navy)';
        }
        stepNodes.forEach((node, idx) => {
            node.classList.remove('active', 'completed');
            if (idx + 1 === step) node.classList.add('active');
            else if (idx + 1 < step) node.classList.add('completed');
        });
        currentStep = step;
        // Remember the step so a returning visitor resumes where they left
        // off (contact step excluded — always re-enter it via the results).
        state.uiStep = Math.min(step, 4);
        save();
        renderSticky(); // after currentStep updates — the bar depends on it
        if (step === 4) centerFeaturedTier(); // slide is visible by now
    };

    const goToStep = (step) => {
        if (isStepAnimating) return;
        const fromSlide = wizard.querySelector('[data-est-step].active');
        const toSlide = slides[step - 1];
        if (!toSlide) return;

        if (step === 4) {
            renderTierCards();
            if (!logoWarmed) {
                logoWarmed = true;
                const img = new Image();
                img.src = 'assets/brand/logo-roly-full.webp';
            }
            estimateId = estimateId || engine.makeEstimateId();
        }

        const setClasses = () => {
            slides.forEach((slide) => slide.classList.remove('active', 'exit'));
            toSlide.classList.add('active');
        };

        const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (fromSlide && fromSlide !== toSlide && !reduceMotion) {
            isStepAnimating = true;
            fromSlide.classList.add('exit');
            setTimeout(() => {
                setClasses();
                applyChrome(step);
                isStepAnimating = false;
            }, 200);
        } else {
            setClasses();
            applyChrome(step);
        }
    };

    // ==========================================================================
    // VALIDATION
    // ==========================================================================
    const validateStep = (step) => {
        clearSlideError(step);
        if (step === 1) {
            if (!state.services.length) {
                setSlideError(1, t('est.val.service', 'Choose at least one project type to continue.'));
                triggerShake();
                return false;
            }
        } else if (step === 2) {
            if (state.services.indexOf('interior') !== -1 && !state.interior.rooms.length) {
                state.interior.rooms.push({ type: 'bedroom', size: 'M', count: 1, surfaces: { walls: true, ceiling: true, trim: false, doors: false }, dims: null });
                save();
                renderRoomRows();
            }
            const totals = compute();
            if (totals.flags.empty) {
                setSlideError(2, t('est.val.scope', 'Select at least one surface to paint so we can build the range.'));
                triggerShake();
                return false;
            }
        } else if (step === 5) {
            if (!fields.name.value.trim()) {
                triggerShake(fields.name, t('app.val.name', 'Enter the name our project manager should ask for.'));
                return false;
            }
            clearFieldError(fields.name);
            if (!fields.phone.value.trim() || fields.phone.value.trim().length < 10) {
                triggerShake(fields.phone, t('app.val.phone', 'Enter a phone number with area code.'));
                return false;
            }
            clearFieldError(fields.phone);
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fields.email.value.trim())) {
                triggerShake(fields.email, t('app.val.email', 'Enter a valid email address.'));
                return false;
            }
            clearFieldError(fields.email);
            if (!/^\d{5}$/.test(fields.zip.value.trim())) {
                triggerShake(fields.zip, t('app.val.zip', 'Enter a 5-digit ZIP code.'));
                return false;
            }
            clearFieldError(fields.zip);
            state.contact.fullName = fields.name.value.trim();
            state.contact.phone = fields.phone.value.trim();
            state.contact.email = fields.email.value.trim();
            state.zip = fields.zip.value.trim();
            save();
        }
        return true;
    };

    // ==========================================================================
    // SUBMIT — mirrors submitLeadForm() in app.js (fire-and-forget webhook,
    // console.log stub while the GoHighLevel URL is not configured).
    // ==========================================================================
    const submitEstimateLead = () => {
        const totals = compute();
        const tier = selectedTier(totals);
        estimateId = estimateId || engine.makeEstimateId();

        const tags = ['Lead-Source-Web', 'Instant-Estimate'];
        if (state.services.indexOf('interior') !== -1) tags.push('Painting-Interior');
        if (state.services.indexOf('exterior') !== -1) tags.push('Painting-Exterior');
        if (state.services.indexOf('cabinets') !== -1) tags.push('Cabinet-Refinishing');
        if (state.addOns.indexOf('drywallRepair') !== -1) tags.push('Smart-Renovations');
        tags.push('Tier-' + tier.id.charAt(0).toUpperCase() + tier.id.slice(1));
        if (totals.flags.outOfArea) tags.push(config.serviceArea.outOfAreaTag);

        const tierPricing = {};
        totals.tiers.forEach((entry) => { tierPricing[entry.id] = { low: entry.low, high: entry.high }; });

        const payload = {
            fullName: state.contact.fullName,
            phoneNumber: state.contact.phone,
            email: state.contact.email,
            zipCode: state.zip,
            preferredContact: state.contact.preferredContact,
            projectType: state.services.join('+'),
            estimateTool: 'instant-estimate-v1',
            estimateId: estimateId,
            configVersion: config.meta.version,
            selectedTier: tier.id,
            tierPricing: tierPricing,
            estimateRangeLow: tier.low,
            estimateRangeHigh: tier.high,
            estimateConfidence: 'planning',
            laborHoursTotal: Math.round(tier.laborHours * 10) / 10,
            measurements: {
                totalWallSqft: Math.round(totals.measurements.totalWallSqft),
                totalCeilingSqft: Math.round(totals.measurements.totalCeilingSqft),
                totalTrimLnft: Math.round(totals.measurements.totalTrimLnft),
                totalDoors: totals.measurements.totalDoors,
                totalRoomCount: totals.measurements.totalRoomCount,
                sidingSqft: Math.round(totals.measurements.sidingSqft),
                cabinetDoors: totals.measurements.cabinetDoors,
                cabinetDrawers: totals.measurements.cabinetDrawers
            },
            lineItems: tier.lineItems.map((item) => ({
                key: item.key, label: item.labelFallback, qty: item.qty, unit: item.unit,
                laborHours: Math.round(item.laborHours * 10) / 10,
                total: item.total === null ? null : Math.round(item.total),
                rangeLow: item.rangeLow || null, rangeHigh: item.rangeHigh || null
            })),
            estimateState: totals.estimateStateNormalized,
            addOns: state.addOns,
            tags: tags,
            source: 'website',
            pageUrl: window.location.href,
            submittedAt: new Date().toISOString()
        };

        const webhook = config.ghlWebhookUrl;
        if (webhook) {
            fetch(webhook, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            }).catch((err) => console.error('GHL webhook POST failed:', err));
        } else {
            console.log('GHL_WEBHOOK_URL not set — estimate payload:', payload);
        }

        showSuccess();
    };

    // Success-card range summary — rebuilt on language switch too.
    const renderSuccessRange = () => {
        if (successCard.style.display !== 'block') return;
        const totals = compute();
        const tier = selectedTier(totals);
        const existing = successCard.querySelector('.success-estimate-range');
        if (existing) existing.remove();
        const rangeCard = document.createElement('div');
        rangeCard.className = 'success-estimate-range';
        rangeCard.innerHTML =
            '<span>' + escapeHtml(t(tier.nameKey, tier.nameFallback)) + ' · ' + escapeHtml(t('est.success.range', 'Your planning range')) + '</span>' +
            '<strong>' + money(tier.low) + ' – ' + money(tier.high) + '</strong>' +
            '<p>' + escapeHtml(t('app.success.note', 'This is a non-binding planning range. Roly confirms the final quote after reviewing photos, access, repairs, materials, and schedule.')) + '</p>';
        const firstParagraph = successCard.querySelector('p');
        if (firstParagraph) firstParagraph.insertAdjacentElement('afterend', rangeCard);
        else successCard.appendChild(rangeCard);
    };

    const showSuccess = () => {
        slidesWrapper.style.opacity = '0.3';
        actionsBar.style.opacity = '0.3';
        setTimeout(() => {
            slidesWrapper.style.display = 'none';
            actionsBar.style.display = 'none';
            if (tracker) tracker.style.display = 'none';
            if (consentNotice) consentNotice.style.display = 'none';
            successCard.style.display = 'block';
            renderSuccessRange();
            renderSticky();
            successCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 800);
    };

    // ==========================================================================
    // PRINTABLE DOCUMENT — fills #estimateDocument; @media print shows only it.
    // ==========================================================================
    const renderEstimateDocument = () => {
        if (!docEl) return;
        const totals = lastTotals || compute();
        const tier = selectedTier(totals);
        estimateId = estimateId || engine.makeEstimateId();
        const dateText = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
        const m = totals.measurements;

        const summaryBits = [];
        if (state.services.indexOf('interior') !== -1 && m.totalRoomCount) {
            summaryBits.push(t('est.doc.sumInterior', 'Interior: {rooms} rooms · ~{sqft} sq ft of walls')
                .replace('{rooms}', m.totalRoomCount)
                .replace('{sqft}', Math.round(m.totalWallSqft).toLocaleString('en-US')));
        }
        if (state.services.indexOf('exterior') !== -1 && m.sidingSqft) {
            summaryBits.push(t('est.doc.sumExterior', 'Exterior: ~{sqft} sq ft of siding & trim')
                .replace('{sqft}', Math.round(m.sidingSqft).toLocaleString('en-US')));
        }
        if (state.services.indexOf('cabinets') !== -1 && (m.cabinetDoors || m.cabinetDrawers)) {
            summaryBits.push(t('est.doc.sumCabinets', 'Cabinets: {doors} doors · {drawers} drawer fronts')
                .replace('{doors}', m.cabinetDoors).replace('{drawers}', m.cabinetDrawers));
        }

        const lineRows = tier.lineItems.map((item) => {
            let amount;
            if (item.total === null) {
                amount = item.included ? t('est.li.included', 'Included')
                    : money(item.rangeLow) + ' – ' + money(item.rangeHigh);
            } else {
                amount = '~' + money(item.total);
            }
            const qty = item.unit === 'job' || item.unit === 'add-on'
                ? '—'
                : item.qty.toLocaleString('en-US') + ' ' + unitLabel(item.unit);
            return '<tr class="est-doc-line-row"><td>' + escapeHtml(t(item.labelKey, item.labelFallback)) + '</td><td>' + escapeHtml(qty) + '</td><td>' + amount + '</td></tr>';
        }).join('');

        const tierCols = totals.tiers.map((entry) => {
            const isSel = entry.id === tier.id;
            return '<td class="' + (isSel ? 'est-doc-tier-selected' : '') + '">' +
                '<strong>' + escapeHtml(t(entry.nameKey, entry.nameFallback)) + (isSel ? ' ✓' : '') + '</strong><br>' +
                money(entry.low) + ' – ' + money(entry.high) + '<br>' +
                '<small>' + escapeHtml(t(entry.paintLineKey, entry.paintLineFallback)) + '</small><br>' +
                '<small>' + escapeHtml(t('est.card.warranty', '{years}-year workmanship warranty').replace('{years}', entry.warrantyYears)) + '</small>' +
            '</td>';
        }).join('');

        const bullets = tier.inclusionKeys.map((key) =>
            '<li>' + escapeHtml(t(key, INCLUSIONS[key] || key)) + '</li>').join('');

        const contactBits = [state.contact.fullName, state.contact.phone, state.contact.email,
            state.zip ? ('ZIP ' + state.zip) : ''].filter(Boolean).map(escapeHtml).join(' · ');

        docEl.innerHTML =
            '<div class="est-doc-header">' +
                '<div class="est-doc-brand">' +
                    '<img src="assets/brand/logo-roly-full.webp" alt="Roly Home Services" loading="lazy" decoding="async">' +
                    '<div>' +
                        '<strong>Roly Home Services</strong><br>' +
                        '<span>' + escapeHtml(t('common.logo.slogan', 'Your Property Best Friend')) + '</span><br>' +
                        '<span>770-769-0008 · rolyhomeservices@gmail.com</span><br>' +
                        '<span>rolyhomeservices.com · Tucker, Atlanta &amp; surrounding areas</span>' +
                    '</div>' +
                '</div>' +
                '<div class="est-doc-meta">' +
                    '<h1>' + escapeHtml(t('est.doc.title', 'Planning Estimate')) + '</h1>' +
                    '<span>' + escapeHtml(t('est.doc.ref', 'Reference')) + ': ' + escapeHtml(estimateId) + '</span><br>' +
                    '<span>' + escapeHtml(t('est.doc.date', 'Date')) + ': ' + escapeHtml(dateText) + '</span>' +
                '</div>' +
            '</div>' +
            (contactBits
                ? '<p class="est-doc-prepared"><strong>' + escapeHtml(t('est.doc.preparedFor', 'Prepared for')) + ':</strong> ' + contactBits + '</p>'
                : '') +
            (summaryBits.length
                ? '<p class="est-doc-summary"><strong>' + escapeHtml(t('est.doc.scope', 'Project scope')) + ':</strong> ' + summaryBits.map(escapeHtml).join(' · ') + '</p>'
                : '') +
            '<h2>' + escapeHtml(t('est.doc.liTitle', 'Work breakdown')) + ' — ' + escapeHtml(t(tier.nameKey, tier.nameFallback)) + '</h2>' +
            '<table class="est-doc-lines">' +
                '<thead><tr><th>' + escapeHtml(t('est.li.head.item', 'Work item')) + '</th><th>' + escapeHtml(t('est.li.head.qty', 'Approx. quantity')) + '</th><th>' + escapeHtml(t('est.li.head.amount', 'Planning amount')) + '</th></tr></thead>' +
                '<tbody>' + lineRows + '</tbody>' +
                '<tfoot><tr><td colspan="2"><strong>' + escapeHtml(t('est.li.total', 'Planning range')) + '</strong></td><td><strong>' + money(tier.low) + ' – ' + money(tier.high) + '</strong></td></tr></tfoot>' +
            '</table>' +
            '<h2>' + escapeHtml(t('est.doc.tiersTitle', 'Your three options')) + '</h2>' +
            '<table class="est-doc-tier-table"><tr>' + tierCols + '</tr></table>' +
            '<h2>' + escapeHtml(t('est.doc.included', 'What your selected package includes')) + '</h2>' +
            '<ul class="est-doc-list">' + bullets + '</ul>' +
            '<div class="est-doc-disclaimer">' +
                '<p><strong>' + escapeHtml(t('estimate.s4.pill', 'Approximate')) + '.</strong> ' + escapeHtml(t('est.doc.disc1', 'This is a non-binding planning estimate based on typical Tucker & Atlanta homes, produced with the details you provided online. It is useful for budgeting and comparing scope levels — it is not a final quote.')) + '</p>' +
                '<p>' + escapeHtml(t('est.doc.disc2', 'Your exact price is confirmed after a free on-site review of surfaces, access, repairs, colors, and schedule. You approve the final number before any work starts.')) + '</p>' +
                '<p>' + escapeHtml(t('est.doc.disc3', 'Fully insured ($2M liability) · EPA Lead-Safe certified · Workmanship warranty on every job.')) + '</p>' +
            '</div>' +
            '<p class="est-doc-footer">Roly Home Services · ' + escapeHtml(t('common.logo.slogan', 'Your Property Best Friend')) + ' · 770-769-0008 · rolyhomeservices@gmail.com</p>';
    };

    const printEstimate = () => {
        renderEstimateDocument();
        const previousTitle = document.title;
        document.title = 'Roly-Estimate-' + (estimateId || 'draft');
        const restoreTitle = () => {
            document.title = previousTitle;
            window.removeEventListener('afterprint', restoreTitle);
        };
        window.addEventListener('afterprint', restoreTitle);
        window.print();
    };

    // ==========================================================================
    // EVENT WIRING
    // ==========================================================================

    // Step 1: service multi-select cards
    wizard.querySelectorAll('[data-est-service]').forEach((box) => {
        const toggle = () => {
            const service = box.getAttribute('data-est-service');
            const idx = state.services.indexOf(service);
            if (idx === -1) state.services.push(service);
            else state.services.splice(idx, 1);
            // Seed one default room so a click-through user still gets a
            // valid estimate (plan default: Bedroom · M ×1).
            if (service === 'interior' && idx === -1 && !state.interior.rooms.length) {
                state.interior.rooms.push({
                    type: 'bedroom', size: 'M', count: 1,
                    surfaces: { walls: true, ceiling: true, trim: false, doors: false },
                    dims: null
                });
                renderRoomRows();
            }
            clearSlideError(1);
            save();
            syncUIFromState();
            renderAddOnRanges();
            renderSticky();
        };
        box.addEventListener('click', toggle);
        box.addEventListener('keydown', (e) => {
            if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); toggle(); }
        });
    });

    // Single-select chip groups
    wizard.querySelectorAll('[data-est-chips]').forEach((group) => {
        const name = group.getAttribute('data-est-chips');
        group.addEventListener('click', (e) => {
            const chip = e.target.closest('.est-chip');
            if (!chip || !group.contains(chip)) return;
            const value = chip.getAttribute('data-value');
            if (name === 'extSize') {
                state.exterior.sizePreset = value;
                state.exterior.approxSqft = null;
                const sqftInput = document.getElementById('estExtSqft');
                if (sqftInput) sqftInput.value = '';
            } else if (name === 'extStories') state.exterior.stories = value;
            else if (name === 'extSiding') state.exterior.siding = value;
            else if (name === 'condInterior') state.interior.condition = value;
            else if (name === 'condExterior') state.exterior.condition = value;
            else if (name === 'condCabinets') state.cabinets.condition = value;
            else if (name === 'contactMethod') state.contact.preferredContact = value;
            save();
            group.querySelectorAll('.est-chip').forEach((c) => c.classList.toggle('selected', c === chip));
            renderSticky();
        });
    });

    // Exterior custom square footage
    const sqftToggle = document.getElementById('estExtSqftToggle');
    const sqftGroup = document.getElementById('estExtSqftGroup');
    const sqftInput = document.getElementById('estExtSqft');
    if (sqftToggle && sqftGroup) {
        sqftToggle.addEventListener('click', () => {
            sqftGroup.hidden = !sqftGroup.hidden;
            if (!sqftGroup.hidden && sqftInput) sqftInput.focus();
        });
    }
    if (sqftInput) {
        sqftInput.addEventListener('input', () => {
            const raw = parseInt(sqftInput.value, 10);
            state.exterior.approxSqft = Number.isFinite(raw) && raw > 0 ? raw : null;
            save();
            renderSticky();
        });
    }

    // Room chips (add) + room rows (delegated)
    wizard.querySelectorAll('[data-est-add-room]').forEach((chip) => {
        chip.addEventListener('click', () => {
            if (state.interior.rooms.length >= config.limits.maxRoomRows) {
                setSlideError(2, t('est.val.maxRooms', 'That is the maximum we can price online — Roly can walk the rest on-site.'));
                return;
            }
            state.interior.rooms.push({
                type: chip.getAttribute('data-est-add-room'),
                size: 'M', count: 1,
                surfaces: { walls: true, ceiling: true, trim: false, doors: false },
                dims: null
            });
            clearSlideError(2);
            save();
            renderRoomRows();
            renderSticky();
        });
    });

    if (roomRowsEl) {
        roomRowsEl.addEventListener('click', (e) => {
            const control = e.target.closest('[data-row-action]');
            if (!control) return;
            const idx = parseInt(control.getAttribute('data-row'), 10);
            const room = state.interior.rooms[idx];
            if (!room) return;
            const action = control.getAttribute('data-row-action');
            if (action === 'remove') {
                state.interior.rooms.splice(idx, 1);
            } else if (action === 'size') {
                room.size = control.getAttribute('data-value');
            } else if (action === 'count') {
                const dir = parseInt(control.getAttribute('data-dir'), 10);
                room.count = Math.max(1, Math.min(config.limits.maxCountPerRow, room.count + dir));
            } else if (action === 'surface') {
                room.surfaces[control.getAttribute('data-value')] = control.checked;
                save();
                renderSticky();
                return; // checkbox keeps its own DOM state — no re-render needed
            }
            save();
            renderRoomRows();
            renderSticky();
        });
    }

    // Cabinet steppers
    wizard.querySelectorAll('[data-est-stepper]').forEach((stepper) => {
        const kind = stepper.getAttribute('data-est-stepper');
        stepper.querySelectorAll('.est-stepper-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                const dir = parseInt(btn.getAttribute('data-dir'), 10);
                const max = kind === 'doors' ? config.limits.maxDoors : config.limits.maxDrawers;
                state.cabinets[kind] = Math.max(0, Math.min(max, state.cabinets[kind] + dir));
                save();
                const valueEl = stepper.querySelector('[data-est-stepper-value]');
                if (valueEl) valueEl.textContent = state.cabinets[kind];
                renderSticky();
            });
        });
    });

    // Add-ons
    wizard.querySelectorAll('[data-est-addon]').forEach((box) => {
        box.addEventListener('change', () => {
            const key = box.getAttribute('data-est-addon');
            const idx = state.addOns.indexOf(key);
            if (box.checked && idx === -1) state.addOns.push(key);
            if (!box.checked && idx !== -1) state.addOns.splice(idx, 1);
            save();
            renderSticky();
        });
    });

    // Tier selection (delegated on the cards container)
    if (tierCardsEl) {
        tierCardsEl.addEventListener('click', (e) => {
            const card = e.target.closest('[data-est-tier]');
            if (!card) return;
            state.selectedTier = card.getAttribute('data-est-tier');
            save();
            renderTierCards();
            renderSticky();
        });
        tierCardsEl.addEventListener('keydown', (e) => {
            const card = e.target.closest('[data-est-tier]');
            if (!card || (e.key !== ' ' && e.key !== 'Enter')) return;
            e.preventDefault();
            state.selectedTier = card.getAttribute('data-est-tier');
            save();
            renderTierCards();
            renderSticky();
        });
    }

    // ZIP note (service-area check — never blocks)
    if (fields.zip && zipNote) {
        fields.zip.addEventListener('input', () => {
            const zip = fields.zip.value.trim();
            state.zip = zip;
            save();
            if (/^\d{5}$/.test(zip)) {
                const inArea = config.serviceArea.zipPrefixes.some((prefix) => zip.indexOf(prefix) === 0);
                zipNote.hidden = inArea;
            } else {
                zipNote.hidden = true;
            }
        });
    }

    // Contact field persistence
    [['name', 'fullName'], ['phone', 'phone'], ['email', 'email']].forEach(([el, key]) => {
        if (!fields[el]) return;
        fields[el].addEventListener('input', () => {
            state.contact[key] = fields[el].value;
            save();
        });
    });

    // Navigation buttons
    nextBtn.addEventListener('click', () => {
        if (!validateStep(currentStep)) return;
        if (currentStep < totalSteps) goToStep(currentStep + 1);
        else submitEstimateLead();
    });
    prevBtn.addEventListener('click', () => {
        if (currentStep > 1) goToStep(currentStep - 1);
    });

    // Print button (success card)
    const printBtn = document.getElementById('estPrintBtn');
    if (printBtn) printBtn.addEventListener('click', printEstimate);

    // Language switch: re-render everything JS-generated
    document.addEventListener('roly:langchange', () => {
        renderAll();
        applyChrome(currentStep);
        renderSuccessRange();
    });

    // ==========================================================================
    // INIT
    // ==========================================================================
    if (restored) {
        const toast = document.createElement('div');
        toast.className = 'est-toast';
        toast.setAttribute('role', 'status');
        toast.textContent = t('est.toast.restored', 'Welcome back — we saved where you left off.');
        wizard.appendChild(toast);
        setTimeout(() => toast.classList.add('visible'), 300);
        setTimeout(() => {
            toast.classList.remove('visible');
            setTimeout(() => toast.remove(), 400);
        }, 5200);
    }

    syncUIFromState();
    renderAll();
    goToStep(restored ? Math.min(state.uiStep || 1, 4) : 1);
});
