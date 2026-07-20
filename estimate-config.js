/* ==========================================================================
   estimate-config.js — Roly Home Services instant-estimate rate card
   --------------------------------------------------------------------------
   EVERY price and speed the instant estimator uses lives in this one file.
   Edit the numbers, save, reload — no other file needs to change.

   How to read the units:
   - Money is in US dollars.
   - "sqft/hr" = square feet ONE painter finishes in ONE hour, INCLUDING
     setup, masking, and cleanup, at two coats unless a comment says otherwise.
   - Multipliers scale labor time: 1.15 means "takes 15% longer".

   >>> TODO(Roly): these are market-based placeholder rates (Atlanta metro,
   >>> 2025-2026 benchmarks). Approve every number — and flip
   >>> meta.approvedByOwner to true — before ads send traffic to the page.
   ========================================================================== */
window.ROLY_ESTIMATE_CONFIG = {

    meta: {
        version: '1.0.0',        // bump when you change numbers (saved with each lead for traceability)
        approvedByOwner: false,  // flip to true once Roly signs off on the rates
        currency: 'USD'          // display currency (formatting only, no conversion)
    },

    // Webhook for the estimate leads. Paste the SAME GoHighLevel inbound
    // webhook URL used in app.js (section 0, GHL_WEBHOOK_URL) — both stay
    // empty until the client provides it; meanwhile payloads log to console.
    ghlWebhookUrl: '',

    pricing: {
        laborRatePerHour: 65,    // what one crew-hour is billed at, fully loaded (wages + insurance + overhead + profit)
        materialsMarkupPct: 0.10,// 10% on paint & sundries to cover pickup trips, waste, and returns
        minimumJobPrice: 750,    // no job is quoted below this, even one small room (mobilization floor)
        rangeSpreadPct: 0.12,    // the visitor sees the computed price ±12% (low end and high end)
        roundToNearest: 50,      // every displayed dollar figure snaps to the nearest $50
        crewSize: 2,             // painters per crew — only used for the "about X-Y days on site" line
        hoursPerDay: 8           // working hours per painter per day — same purpose as crewSize
    },

    interior: {
        productionRates: {
            wallsSqftPerHour: 90,   // wall area (2 coats, rolled + cut-in) one painter finishes per hour
            ceilingsSqftPerHour: 65,// ceiling area (2 coats) per hour — slower than walls (overhead work)
            trimLnftPerHour: 30,    // linear feet of baseboard/casing (caulked + 2 coats, brushed) per hour
            hoursPerDoor: 0.75,     // one door slab + its frame, one side, brushed 2 coats
            hoursPerWindow: 0.4     // one window sash/frame (pro mode only — the public wizard sends 0 windows)
        },
        // Share of the wall area that actually gets painted. Kitchens and baths
        // have cabinets, tile, and mirrors covering part of the walls.
        wallAreaFactorByType: { kitchen: 0.70, bathroom: 0.85, default: 1.0 },
        // Extra time for hard-to-reach spaces (ladders/planks in stair openings).
        accessMultiplierByType: { stairwell: 1.25, default: 1.0 },
        // Trim length = room perimeter × this factor (covers baseboards PLUS
        // door and window casings).
        trimLnftPerimeterFactor: 1.3,
        // Whole-project wall condition — multiplies ALL interior labor hours.
        conditionMultipliers: {
            clean: 1.0,          // color change on well-kept walls
            average: 1.12,       // normal scuffs, nail holes, light patching (+12% time)
            repairs: 1.30        // visible drywall or texture repairs before painting (+30% time)
        },
        // Room presets: assumed size in feet as [length, width, height], plus
        // the typical number of painted door sides. The S / M / L chips in the
        // wizard map straight to these dimensions — homeowners never measure.
        roomPresets: {
            bedroom:   { S: [10, 10, 8],  M: [12, 12, 8],  L: [14, 16, 9],  doors: 2 },
            primary:   { S: [13, 14, 9],  M: [14, 16, 9],  L: [16, 20, 10], doors: 3 },
            living:    { S: [12, 14, 8],  M: [15, 18, 9],  L: [18, 22, 10], doors: 1 },
            dining:    { S: [10, 12, 8],  M: [12, 14, 9],  L: [14, 16, 10], doors: 0 },
            kitchen:   { S: [10, 10, 8],  M: [12, 14, 9],  L: [16, 20, 9],  doors: 1 },
            bathroom:  { S: [5, 8, 8],    M: [8, 10, 8],   L: [10, 12, 9],  doors: 1 },
            office:    { S: [10, 10, 8],  M: [11, 12, 8],  L: [12, 14, 9],  doors: 1 },
            hallway:   { S: [3, 10, 8],   M: [4, 16, 8],   L: [5, 24, 9],   doors: 0 },
            stairwell: { S: [4, 10, 16],  M: [4, 14, 17],  L: [6, 16, 18],  doors: 0 }
        },
        sundriesPerRoom: 30      // tape, plastic, caulk, patch compound, etc. per room
    },

    exterior: {
        productionRates: {
            sidingSqftPerHour: 65 // siding (2 coats, spray + backroll, incl. scrape/mask/ladders) per hour
        },
        trimFactor: 0.35,        // fascia, soffit, corners, and window trim add 35% on top of siding hours
        // Converts "living sqft" into paintable siding sqft (a 2-story home has
        // more wall per living sqft than a ranch).
        storyWallFactor: { one: 0.85, two: 1.15, three: 1.30 },
        // Ladder / lift slowdown by height.
        storyAccessMultiplier: { one: 1.0, two: 1.15, three: 1.35 },
        // Surface texture and absorption slowdown by siding material.
        sidingMultipliers: { vinyl: 1.0, fiberCement: 1.0, wood: 1.15, brick: 1.25, stucco: 1.15 },
        // Weathering = extra scraping, sanding, and spot-priming time.
        conditionMultipliers: { clean: 1.0, weathered: 1.15, peeling: 1.40 },
        // "How big is your home?" chips → assumed living square feet.
        sizePresets: { small: 1300, medium: 2000, large: 2800, estate: 3800 },
        approxSqftLimits: { min: 400, max: 8000 }, // typed square footage outside this is clamped
        sundriesFlat: 150        // masking paper/plastic, caulk, spot primer per exterior job
    },

    cabinets: {
        hoursPerDoor: 2.0,       // full spray process per door: degrease, sand, prime, 2 topcoats, both faces + share of the frames
        hoursPerDrawer: 1.0,     // same process per drawer front
        gallonsPerDoor: 0.09,    // primer + enamel one door consumes (both faces, three passes)
        gallonsPerDrawer: 0.035, // same for one drawer front
        conditionMultipliers: { clean: 1.0, worn: 1.15, heavy: 1.35 }, // grease / grain-filling / damage prep time
        maxPieces: 80,           // stepper cap — anything bigger needs a site visit anyway
        sundriesFlat: 150        // masking film, degreaser, filler, fresh screws, etc.
    },

    materials: {
        coveragePerCoat: {       // sqft one gallon covers in ONE coat (planning numbers, waste included)
            interiorWalls: 375,
            ceilings: 350,
            exterior: 300
        },
        coats: 2,                // standard professional spec everywhere; tiers add depth via prep, not fewer coats
        trimGallonsPerLnftCoat: 1 / 400, // one gallon of trim enamel covers ~400 linear feet per coat
        doorGallonsEach: 0.10,   // slab + frame, 2 coats
        ceilingPaintPerGallon: 42 // flat ceiling white (same product in every tier)
    },

    /* ----------------------------------------------------------------------
       The three packages (Good / Better / Best).
       - laborMultiplier scales prep depth (time).
       - paintPerGallon is what ROLY PAYS (contractor pricing) — the customer
         price comes out of the math; per-gallon cost is never shown.
       - materialsFactor adds gallons for the deeper spot-prime / extra-pass
         work in the higher tiers.
       - inclusionKeys are the bullet lists on the tier cards; the English
         text lives in the page, Spanish in i18n/es/estimate.js.
       ---------------------------------------------------------------------- */
    tiers: [
        {
            id: 'essential',
            nameKey: 'est.tier.essential.name',      nameFallback: 'Essential',
            taglineKey: 'est.tier.essential.tagline', taglineFallback: 'A clean, professional repaint',
            laborMultiplier: 1.0,   // baseline prep: clean-down, spot patch, caulk as needed
            materialsFactor: 1.0,   // standard two coats
            paintPerGallon: { interior: 45, exterior: 50, cabinets: 55 }, // SuperPaint / SuperPaint / ProClassic
            paintLineKey: 'est.tier.essential.paint', paintLineFallback: 'Sherwin-Williams SuperPaint',
            warrantyYears: 2,       // never below the site-wide advertised 2-year warranty
            badge: null,
            inclusionKeys: [
                'est.inc.protect', 'est.inc.spotPrep', 'est.inc.twoCoats',
                'est.inc.superpaint', 'est.inc.cleanup', 'est.inc.warranty2'
            ]
        },
        {
            id: 'signature',
            nameKey: 'est.tier.signature.name',      nameFallback: 'Signature',
            taglineKey: 'est.tier.signature.tagline', taglineFallback: 'Our most popular — deeper prep, washable finish',
            laborMultiplier: 1.15,  // +15% time: full sanding pass, dedicated caulk/patch round, furniture handling
            materialsFactor: 1.05,  // a little extra paint for full-height cut-ins and the touch-up kit
            paintPerGallon: { interior: 60, exterior: 62, cabinets: 75 }, // Duration / Duration / Emerald Urethane
            paintLineKey: 'est.tier.signature.paint', paintLineFallback: 'Sherwin-Williams Duration',
            warrantyYears: 2,
            badge: 'mostPopular',   // renders the "Most popular" ribbon; only one tier may carry it
            inclusionKeys: [
                'est.inc.everythingEssential', 'est.inc.fullSand', 'est.inc.caulkPass',
                'est.inc.duration', 'est.inc.furniture', 'est.inc.colorConsult',
                'est.inc.touchupKit', 'est.inc.warranty2'
            ]
        },
        {
            id: 'premium',
            nameKey: 'est.tier.premium.name',      nameFallback: 'Premium Shield',
            taglineKey: 'est.tier.premium.tagline', taglineFallback: 'Maximum prep, top-line paint, longest protection',
            laborMultiplier: 1.35,  // +35% time: deep prep, primer where needed, minor drywall repairs included
            materialsFactor: 1.15,  // primer + extra passes on dark-to-light color changes
            paintPerGallon: { interior: 75, exterior: 78, cabinets: 95 }, // Emerald / Emerald / Emerald Urethane + hard topcoat
            paintLineKey: 'est.tier.premium.paint', paintLineFallback: 'Sherwin-Williams Emerald',
            warrantyYears: 3,       // extended workmanship warranty is the Premium hook
            badge: null,
            inclusionKeys: [
                'est.inc.everythingSignature', 'est.inc.deepPrep', 'est.inc.drywallIncluded',
                'est.inc.emerald', 'est.inc.washIncluded', 'est.inc.warranty3', 'est.inc.checkin'
            ]
        }
    ],

    // Add-ons stay simple flat ranges (same numbers as the lead form's rate
    // card) — they are NOT tiered and NOT multiplied; their low/high is added
    // on top of the final tier range.
    addOns: {
        drywallRepair: {
            low: 450, high: 1800,
            labelKey: 'est.addon.drywall', labelFallback: 'Drywall & surface repairs'
        },
        pressureWashing: {
            low: 450, high: 1200,
            labelKey: 'est.addon.pressure', labelFallback: 'Pressure washing',
            includedInTierForExterior: 'premium' // shows "Included" ($0) on Premium when an exterior is quoted
        },
        deckFence: {
            low: 900, high: 3600,
            labelKey: 'est.addon.deck', labelFallback: 'Deck or fence staining'
        }
    },

    limits: {
        maxRoomRows: 10,         // distinct room lines a visitor can add
        maxCountPerRow: 8,       // count stepper cap per room line
        maxTotalRooms: 20,       // absolute cap — beyond this we suggest booking a walkthrough
        maxDoors: 60,            // cabinet door stepper cap
        maxDrawers: 30           // drawer front stepper cap
    },

    serviceArea: {
        zipPrefixes: ['300', '301', '303', '305', '306'], // metro-Atlanta ZIP prefixes considered in-area
        outOfAreaTag: 'Out-of-Service-Area'               // GHL tag when the ZIP does not match — the lead is still captured
    }
};
