/* ==========================================================================
   estimate-engine.js — pure calculation core for the instant estimator
   --------------------------------------------------------------------------
   No DOM access. Every function takes plain data plus the rate card
   (window.ROLY_ESTIMATE_CONFIG) and returns plain objects, so the public
   wizard (estimate.js), the GHL payload builder, and the pro mode
   (pro-estimate.js) all share one brain — and it stays testable from the
   browser console:

     RolyEstimateEngine.computeTierTotals({ services:['interior'] },
                                          window.ROLY_ESTIMATE_CONFIG)

   Method (the PaintScout production-rate approach): user-friendly inputs →
   surface quantities (sqft / linear ft / counts) → labor hours via
   production rates + paint gallons via coverage → dollars per tier.
   ========================================================================== */
(function () {
    'use strict';

    // ---- numeric helpers ---------------------------------------------------
    const roundTo = (value, step) => Math.round(value / step) * step;
    const floorTo = (value, step) => Math.floor(value / step) * step;
    const ceilTo = (value, step) => Math.ceil(value / step) * step;
    const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
    const toInt = (value, fallback) => {
        const n = parseInt(value, 10);
        return Number.isFinite(n) ? n : fallback;
    };
    const pickEnum = (value, allowed, fallback) => (allowed.indexOf(value) !== -1 ? value : fallback);

    // formatMoney(1234, cfg) -> "$1,250" — the single source of truth for
    // display. Intl keeps "$" + en-US grouping in both site languages.
    const formatMoney = (value, config) => {
        const snapped = roundTo(value, config.pricing.roundToNearest);
        return new Intl.NumberFormat('en-US', {
            style: 'currency',
            currency: config.meta.currency,
            maximumFractionDigits: 0
        }).format(snapped);
    };

    // "RHS-20260719-4821" — public reference number for the printed document.
    const makeEstimateId = () => {
        const now = new Date();
        const pad = (n) => String(n).padStart(2, '0');
        const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
        const rand = String(Math.floor(1000 + Math.random() * 9000));
        return `RHS-${stamp}-${rand}`;
    };

    // ---- input hygiene -------------------------------------------------------
    // Returns a safe copy of the wizard state: unknown enums fall back to
    // defaults, every count is clamped to config.limits, and numbers are
    // coerced. The UI calls this before every compute so absurd or malformed
    // input can never break the math. Sets `capped` when any limit fired.
    const normalizeState = (raw, config) => {
        const src = raw || {};
        const lim = config.limits;
        let capped = false;

        const services = Array.isArray(src.services)
            ? src.services.filter((s) => ['interior', 'exterior', 'cabinets'].indexOf(s) !== -1)
            : [];

        const roomsSrc = Array.isArray(src.interior && src.interior.rooms) ? src.interior.rooms : [];
        if (roomsSrc.length > lim.maxRoomRows) capped = true;
        let totalRooms = 0;
        const rooms = roomsSrc.slice(0, lim.maxRoomRows).map((room) => {
            const type = config.interior.roomPresets[room && room.type] ? room.type : 'bedroom';
            let count = clamp(toInt(room && room.count, 1), 1, lim.maxCountPerRow);
            if (count !== toInt(room && room.count, 1)) capped = true;
            if (totalRooms + count > lim.maxTotalRooms) {
                count = Math.max(0, lim.maxTotalRooms - totalRooms);
                capped = true;
            }
            totalRooms += count;
            const surfaces = room && room.surfaces ? room.surfaces : {};
            return {
                type: type,
                size: pickEnum(room && room.size, ['S', 'M', 'L'], 'M'),
                count: count,
                surfaces: {
                    walls: surfaces.walls !== false,
                    ceiling: surfaces.ceiling !== false,
                    trim: Boolean(surfaces.trim),
                    doors: Boolean(surfaces.doors)
                },
                // Pro mode only: explicit measurements override the preset.
                dims: room && room.dims && Number(room.dims.lengthFt) > 0 ? {
                    lengthFt: clamp(Number(room.dims.lengthFt), 3, 60),
                    widthFt: clamp(Number(room.dims.widthFt) || 1, 1, 60),
                    heightFt: clamp(Number(room.dims.heightFt) || 8, 6, 24),
                    doors: clamp(toInt(room.dims.doors, 0), 0, 12),
                    windows: clamp(toInt(room.dims.windows, 0), 0, 20)
                } : null
            };
        }).filter((room) => room.count > 0);

        const ext = src.exterior || {};
        const extLimits = config.exterior.approxSqftLimits;
        const approxSqftRaw = Number(ext.approxSqft);
        const approxSqft = approxSqftRaw > 0 ? clamp(approxSqftRaw, extLimits.min, extLimits.max) : null;
        if (approxSqftRaw > 0 && approxSqft !== approxSqftRaw) capped = true;

        const cab = src.cabinets || {};
        let doors = clamp(toInt(cab.doors, 20), 0, config.limits.maxDoors);
        let drawers = clamp(toInt(cab.drawers, 8), 0, config.limits.maxDrawers);
        if (doors + drawers > config.cabinets.maxPieces) {
            drawers = Math.max(0, config.cabinets.maxPieces - doors);
            capped = true;
        }

        const addOns = Array.isArray(src.addOns)
            ? src.addOns.filter((key) => Boolean(config.addOns[key]))
            : [];

        const tierIds = config.tiers.map((tier) => tier.id);

        return {
            version: 1,
            services: services,
            interior: {
                rooms: rooms,
                condition: pickEnum(src.interior && src.interior.condition, ['clean', 'average', 'repairs'], 'average')
            },
            exterior: {
                sizePreset: pickEnum(ext.sizePreset, ['small', 'medium', 'large', 'estate'], 'medium'),
                approxSqft: approxSqft,
                measuredSidingSqft: Number(ext.measuredSidingSqft) > 0
                    ? clamp(Number(ext.measuredSidingSqft), 200, 20000) : null,
                stories: pickEnum(ext.stories, ['one', 'two', 'three'], 'two'),
                siding: pickEnum(ext.siding, ['vinyl', 'fiberCement', 'wood', 'brick', 'stucco'], 'vinyl'),
                condition: pickEnum(ext.condition, ['clean', 'weathered', 'peeling'], 'weathered')
            },
            cabinets: {
                doors: doors,
                drawers: drawers,
                condition: pickEnum(cab.condition, ['clean', 'worn', 'heavy'], 'worn')
            },
            addOns: addOns,
            selectedTier: pickEnum(src.selectedTier, tierIds, 'signature'),
            zip: typeof src.zip === 'string' ? src.zip.trim() : '',
            contact: src.contact || {},
            capped: capped
        };
    };

    // ---- quantities ----------------------------------------------------------
    // Surface quantities for ONE room row (before its count multiplier).
    const computeRoomQuantities = (room, config) => {
        const preset = config.interior.roomPresets[room.type];
        const dims = room.dims
            ? [room.dims.lengthFt, room.dims.widthFt, room.dims.heightFt]
            : preset[room.size];
        const length = dims[0];
        const width = dims[1];
        const height = dims[2];
        const perimeter = 2 * (length + width);
        const factors = config.interior.wallAreaFactorByType;
        const wallFactor = factors[room.type] !== undefined ? factors[room.type] : factors.default;
        return {
            wallSqft: perimeter * height * wallFactor,
            ceilingSqft: length * width,
            trimLnft: perimeter * config.interior.trimLnftPerimeterFactor,
            doors: room.dims ? room.dims.doors : preset.doors,
            windows: room.dims ? room.dims.windows : 0
        };
    };

    // Aggregated measurable quantities — reused by line items, the printable
    // document, and the GHL payload's `measurements` field.
    const computeMeasurements = (state, config) => {
        const result = {
            rooms: [],
            totalWallSqft: 0, totalCeilingSqft: 0, totalTrimLnft: 0,
            totalDoors: 0, totalWindows: 0, totalRoomCount: 0,
            interiorAccessHoursFactor: 0,
            sidingSqft: 0, cabinetDoors: 0, cabinetDrawers: 0
        };

        if (state.services.indexOf('interior') !== -1) {
            state.interior.rooms.forEach((room) => {
                const q = computeRoomQuantities(room, config);
                const accessFactors = config.interior.accessMultiplierByType;
                const access = accessFactors[room.type] !== undefined ? accessFactors[room.type] : accessFactors.default;
                result.rooms.push({
                    type: room.type, size: room.size, count: room.count,
                    surfaces: room.surfaces, access: access,
                    wallSqft: room.surfaces.walls ? q.wallSqft * room.count : 0,
                    ceilingSqft: room.surfaces.ceiling ? q.ceilingSqft * room.count : 0,
                    trimLnft: room.surfaces.trim ? q.trimLnft * room.count : 0,
                    doors: room.surfaces.doors ? q.doors * room.count : 0,
                    windows: q.windows * room.count
                });
                result.totalRoomCount += room.count;
            });
            result.rooms.forEach((room) => {
                result.totalWallSqft += room.wallSqft;
                result.totalCeilingSqft += room.ceilingSqft;
                result.totalTrimLnft += room.trimLnft;
                result.totalDoors += room.doors;
                result.totalWindows += room.windows;
            });
        }

        if (state.services.indexOf('exterior') !== -1) {
            const ext = state.exterior;
            if (ext.measuredSidingSqft) {
                result.sidingSqft = ext.measuredSidingSqft;
            } else {
                const livingSqft = ext.approxSqft || config.exterior.sizePresets[ext.sizePreset];
                result.sidingSqft = livingSqft * config.exterior.storyWallFactor[ext.stories];
            }
        }

        if (state.services.indexOf('cabinets') !== -1) {
            result.cabinetDoors = state.cabinets.doors;
            result.cabinetDrawers = state.cabinets.drawers;
        }

        return result;
    };

    // ---- line items ----------------------------------------------------------
    // One line item per surface group per service, priced for ONE tier:
    //   { key, labelKey, labelFallback, qty, unit, laborHours,
    //     laborCost, materialCost, total }
    // Add-on rows carry { rangeLow, rangeHigh, total: null } instead.
    const computeLineItems = (state, config, tier) => {
        const items = [];
        const rate = config.pricing.laborRatePerHour;
        const markup = 1 + config.pricing.materialsMarkupPct;
        const matFactor = tier.materialsFactor * markup;
        const coats = config.materials.coats;
        const cov = config.materials.coveragePerCoat;
        const m = computeMeasurements(state, config);

        const pushItem = (key, labelKey, labelFallback, qty, unit, rawHours, materialsRaw) => {
            if (qty <= 0 && rawHours <= 0 && materialsRaw <= 0) return;
            const laborHours = rawHours * tier.laborMultiplier;
            const laborCost = laborHours * rate;
            const materialCost = materialsRaw * matFactor;
            items.push({
                key: key, labelKey: labelKey, labelFallback: labelFallback,
                qty: Math.round(qty), unit: unit,
                laborHours: laborHours, laborCost: laborCost,
                materialCost: materialCost, total: laborCost + materialCost
            });
        };

        // -- Interior: hours aggregate per surface across rooms (each room's
        //    access multiplier applies), then the whole-project condition
        //    multiplier scales every interior surface.
        if (state.services.indexOf('interior') !== -1 && m.rooms.length) {
            const pr = config.interior.productionRates;
            const cond = config.interior.conditionMultipliers[state.interior.condition];
            let wallHours = 0, ceilingHours = 0, trimHours = 0, doorHours = 0, windowHours = 0;
            m.rooms.forEach((room) => {
                wallHours += (room.wallSqft / pr.wallsSqftPerHour) * room.access;
                ceilingHours += (room.ceilingSqft / pr.ceilingsSqftPerHour) * room.access;
                trimHours += (room.trimLnft / pr.trimLnftPerHour) * room.access;
                doorHours += room.doors * pr.hoursPerDoor * room.access;
                windowHours += room.windows * pr.hoursPerWindow * room.access;
            });

            pushItem('interior.walls', 'est.li.walls', 'Interior walls — 2 coats',
                m.totalWallSqft, 'sq ft', wallHours * cond,
                (m.totalWallSqft * coats / cov.interiorWalls) * tier.paintPerGallon.interior);
            pushItem('interior.ceilings', 'est.li.ceilings', 'Ceilings — 2 coats',
                m.totalCeilingSqft, 'sq ft', ceilingHours * cond,
                (m.totalCeilingSqft * coats / cov.ceilings) * config.materials.ceilingPaintPerGallon);
            pushItem('interior.trim', 'est.li.trim', 'Trim & baseboards',
                m.totalTrimLnft, 'ln ft', trimHours * cond,
                (m.totalTrimLnft * coats * config.materials.trimGallonsPerLnftCoat) * tier.paintPerGallon.cabinets);
            pushItem('interior.doors', 'est.li.doors', 'Doors & frames',
                m.totalDoors, 'doors', doorHours * cond,
                (m.totalDoors * config.materials.doorGallonsEach) * tier.paintPerGallon.cabinets);
            if (m.totalWindows > 0) {
                pushItem('interior.windows', 'est.li.windows', 'Window sashes & frames',
                    m.totalWindows, 'windows', windowHours * cond, 0);
            }
            pushItem('interior.sundries', 'est.li.suppliesInt', 'Site protection & supplies',
                m.totalRoomCount, 'rooms', 0,
                m.totalRoomCount * config.interior.sundriesPerRoom);
        }

        // -- Exterior: siding + a trim share, with material/condition/story
        //    multipliers on the hours.
        if (state.services.indexOf('exterior') !== -1 && m.sidingSqft > 0) {
            const exCfg = config.exterior;
            const ext = state.exterior;
            const multi = exCfg.sidingMultipliers[ext.siding]
                * exCfg.conditionMultipliers[ext.condition]
                * exCfg.storyAccessMultiplier[ext.stories];
            const baseHours = (m.sidingSqft / exCfg.productionRates.sidingSqftPerHour) * multi;
            const gallonsSiding = m.sidingSqft * coats / cov.exterior;

            pushItem('exterior.siding', 'est.li.siding', 'Siding — spray & backroll, 2 coats',
                m.sidingSqft, 'sq ft', baseHours,
                gallonsSiding * tier.paintPerGallon.exterior);
            pushItem('exterior.trim', 'est.li.extTrim', 'Exterior trim, fascia & corners',
                Math.round(m.sidingSqft * exCfg.trimFactor), 'sq ft', baseHours * exCfg.trimFactor,
                gallonsSiding * exCfg.trimFactor * 0.5 * tier.paintPerGallon.exterior);
            pushItem('exterior.sundries', 'est.li.suppliesExt', 'Masking & prep supplies',
                1, 'job', 0, exCfg.sundriesFlat);
        }

        // -- Cabinets: per-piece spray process.
        if (state.services.indexOf('cabinets') !== -1 && (m.cabinetDoors > 0 || m.cabinetDrawers > 0)) {
            const cabCfg = config.cabinets;
            const cond = cabCfg.conditionMultipliers[state.cabinets.condition];
            pushItem('cabinets.doors', 'est.li.cabDoors', 'Cabinet doors — spray refinishing',
                m.cabinetDoors, 'doors', m.cabinetDoors * cabCfg.hoursPerDoor * cond,
                m.cabinetDoors * cabCfg.gallonsPerDoor * tier.paintPerGallon.cabinets);
            pushItem('cabinets.drawers', 'est.li.cabDrawers', 'Drawer fronts — spray refinishing',
                m.cabinetDrawers, 'fronts', m.cabinetDrawers * cabCfg.hoursPerDrawer * cond,
                m.cabinetDrawers * cabCfg.gallonsPerDrawer * tier.paintPerGallon.cabinets);
            pushItem('cabinets.sundries', 'est.li.suppliesCab', 'Degreaser, filler & masking film',
                1, 'job', 0, cabCfg.sundriesFlat);
        }

        // -- Add-ons: flat ranges appended after the priced work.
        state.addOns.forEach((key) => {
            const addOn = config.addOns[key];
            const included = addOn.includedInTierForExterior === tier.id
                && state.services.indexOf('exterior') !== -1;
            items.push({
                key: 'addon.' + key,
                labelKey: addOn.labelKey, labelFallback: addOn.labelFallback,
                qty: 1, unit: 'add-on',
                laborHours: 0, laborCost: 0, materialCost: 0, total: null,
                rangeLow: included ? 0 : addOn.low,
                rangeHigh: included ? 0 : addOn.high,
                included: included
            });
        });

        return items;
    };

    // ---- totals ----------------------------------------------------------------
    // computeTierTotals(state, config) -> {
    //   engineVersion, estimateStateNormalized, measurements,
    //   tiers: [ { id, warrantyYears, badge, laborHours, paintGallons,
    //              subtotal, low, high, days: [min, max], lineItems } ],
    //   flags: { empty, hitMinimum, cappedInputs, outOfArea } }
    const computeTierTotals = (state, config) => {
        const s = normalizeState(state, config);
        const spread = config.pricing.rangeSpreadPct;
        const step = config.pricing.roundToNearest;
        const perDay = config.pricing.crewSize * config.pricing.hoursPerDay;
        const measurements = computeMeasurements(s, config);
        let anyWork = false;
        let hitMinimum = false;

        const tiers = config.tiers.map((tier) => {
            const lineItems = computeLineItems(s, config, tier);
            const priced = lineItems.filter((item) => item.total !== null);
            const laborHours = priced.reduce((sum, item) => sum + item.laborHours, 0);
            const raw = priced.reduce((sum, item) => sum + item.total, 0);
            const addLow = lineItems.reduce((sum, item) => sum + (item.rangeLow || 0), 0);
            const addHigh = lineItems.reduce((sum, item) => sum + (item.rangeHigh || 0), 0);

            if (raw > 0) anyWork = true;
            const subtotal = raw > 0 ? Math.max(raw, config.pricing.minimumJobPrice) : 0;
            if (raw > 0 && subtotal > raw) {
                hitMinimum = true;
                lineItems.push({
                    key: 'adjustments.minimum',
                    labelKey: 'est.li.minimum', labelFallback: 'Minimum project investment',
                    qty: 1, unit: 'job', laborHours: 0, laborCost: 0,
                    materialCost: subtotal - raw, total: subtotal - raw
                });
            }

            // Paint gallons across priced surfaces (planning figure for the doc).
            const gallons = priced.reduce((sum, item) => {
                if (item.key === 'interior.walls') return sum + item.qty * config.materials.coats / config.materials.coveragePerCoat.interiorWalls;
                if (item.key === 'interior.ceilings') return sum + item.qty * config.materials.coats / config.materials.coveragePerCoat.ceilings;
                if (item.key === 'exterior.siding') return sum + item.qty * config.materials.coats / config.materials.coveragePerCoat.exterior;
                return sum;
            }, 0);

            return {
                id: tier.id,
                nameKey: tier.nameKey, nameFallback: tier.nameFallback,
                taglineKey: tier.taglineKey, taglineFallback: tier.taglineFallback,
                paintLineKey: tier.paintLineKey, paintLineFallback: tier.paintLineFallback,
                inclusionKeys: tier.inclusionKeys,
                warrantyYears: tier.warrantyYears,
                badge: tier.badge,
                laborHours: laborHours,
                paintGallons: Math.ceil(gallons * tier.materialsFactor),
                subtotal: subtotal,
                low: subtotal > 0 ? floorTo(subtotal * (1 - spread), step) + addLow : 0,
                high: subtotal > 0 ? ceilTo(subtotal * (1 + spread), step) + addHigh : 0,
                days: subtotal > 0 ? [
                    Math.max(1, Math.round(laborHours / perDay)),
                    Math.max(1, Math.round((laborHours * 1.3) / perDay))
                ] : [0, 0],
                lineItems: lineItems
            };
        });

        const zip = s.zip;
        const inArea = !zip || config.serviceArea.zipPrefixes.some((prefix) => zip.indexOf(prefix) === 0);

        return {
            engineVersion: config.meta.version,
            estimateStateNormalized: s,
            measurements: measurements,
            tiers: tiers,
            flags: {
                empty: !anyWork,
                hitMinimum: hitMinimum,
                cappedInputs: s.capped,
                outOfArea: Boolean(zip) && !inArea
            }
        };
    };

    window.RolyEstimateEngine = {
        normalizeState: normalizeState,
        computeRoomQuantities: computeRoomQuantities,
        computeMeasurements: computeMeasurements,
        computeLineItems: computeLineItems,
        computeTierTotals: computeTierTotals,
        formatMoney: formatMoney,
        makeEstimateId: makeEstimateId
    };
})();
