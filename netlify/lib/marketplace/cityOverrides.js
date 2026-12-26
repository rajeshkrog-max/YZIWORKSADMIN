// Hand-verified overrides for the 220 seeded cities in INDIAN_CITIES (spec 0011 AC-1).
// Each entry keyed by `${label}|${state}` either:
//   - links the seeded city to one official LGD Localbody Code (`code`), keeping its seeded id/slug/label, or
//   - keeps the seeded city standalone (`keepStandalone: true`) when it is not a single entry in the ULB file.
// Optional `aliases` are stored in `search_aliases` (in placeKey form) so old/alternate names still match.

export const CITY_OVERRIDES = Object.freeze({
  // Andhra Pradesh
  'Vijayawada|Andhra Pradesh': { code: '251746' },
  'Nellore|Andhra Pradesh': { code: '251772' },
  'Kadapa|Andhra Pradesh': { code: '251782', aliases: ['cuddapah'] },
  'Amaravati|Andhra Pradesh': { keepStandalone: true },
  // Arunachal Pradesh
  'Itanagar|Arunachal Pradesh': { code: '276621' },
  // Assam
  'Dispur|Assam': { keepStandalone: true },
  // Bihar
  'Purnia|Bihar': { code: '249592', aliases: ['purnea'] },
  // Chhattisgarh
  'Naya Raipur|Chhattisgarh': { keepStandalone: true, aliases: ['atal nagar'] },
  // Goa
  'Panaji|Goa': { code: '252071', aliases: ['panjim'] },
  'Vasco da Gama|Goa': { code: '252084', aliases: ['mormugao', 'vasco'] },
  // Gujarat
  'Ahmedabad|Gujarat': { code: '251096', aliases: ['ahmadabad', 'amdavad'] },
  'Mehsana|Gujarat': { code: '251068', aliases: ['mahesana'] },
  // Jharkhand
  'Bokaro Steel City|Jharkhand': { keepStandalone: true, aliases: ['bokaro'] },
  'Hazaribagh|Jharkhand': { code: '248130', aliases: ['hazaribag'] },
  // Karnataka
  'Bengaluru|Karnataka': { keepStandalone: true, aliases: ['bangalore', 'bengaluru urban'] },
  'Mysuru|Karnataka': { aliases: ['mysore'] },
  'Mangaluru|Karnataka': { aliases: ['mangalore'] },
  'Belagavi|Karnataka': { aliases: ['belgaum'] },
  'Hubballi|Karnataka': { keepStandalone: true, aliases: ['hubli'] },
  'Dharwad|Karnataka': { keepStandalone: true },
  'Kalaburagi|Karnataka': { code: '248127', aliases: ['gulbarga'] },
  'Vijayapura|Karnataka': { code: '251993', aliases: ['bijapur'] },
  'Ballari|Karnataka': { aliases: ['bellary'] },
  'Shivamogga|Karnataka': { aliases: ['shimoga'] },
  'Tumakuru|Karnataka': { aliases: ['tumkur'] },
  // Kerala
  'Thiruvananthapuram|Kerala': { aliases: ['trivandrum'] },
  'Kochi|Kerala': { aliases: ['cochin', 'ernakulam'] },
  'Kozhikode|Kerala': { aliases: ['calicut'] },
  // Maharashtra
  'Mumbai|Maharashtra': { code: '251488', aliases: ['bombay', 'greater mumbai', 'mumbai suburban'] },
  'Sangli|Maharashtra': { code: '251639', aliases: ['sangli miraj kupwad'] },
  'Ahmednagar|Maharashtra': { code: '251548', aliases: ['ahmadnagar', 'ahilyanagar'] },
  'Nanded|Maharashtra': { code: '251401', aliases: ['nanded waghala'] },
  'Aurangabad|Maharashtra': { aliases: ['chhatrapati sambhajinagar', 'sambhajinagar'] },
  // Nagaland
  'Kohima|Nagaland': { code: '249722' },
  'Dimapur|Nagaland': { code: '249720' },
  // Odisha
  'Cuttack|Odisha': { code: '250501', aliases: ['kataka'] },
  'Rourkela|Odisha': { code: '250467', aliases: ['raurkela'] },
  'Berhampur|Odisha': { code: '250543', aliases: ['brahmapur'] },
  // Punjab
  'Mohali|Punjab': { code: '248325', aliases: ['sas nagar', 'sahibzada ajit singh nagar', 's a s nagar mohali'] },
  // Rajasthan
  'Jodhpur|Rajasthan': { keepStandalone: true },
  // Sikkim
  'Gangtok|Sikkim': { code: '249694' },
  // Tamil Nadu
  'Chennai|Tamil Nadu': { code: '252294', aliases: ['madras', 'greater chennai'] },
  'Tiruchirappalli|Tamil Nadu': { aliases: ['trichy'] },
  'Thoothukudi|Tamil Nadu': { aliases: ['tuticorin'] },
  // Telangana
  'Secunderabad|Telangana': { keepStandalone: true },
  // Tripura
  'Agartala|Tripura': { code: '249785' },
  // Uttar Pradesh
  'Prayagraj|Uttar Pradesh': { aliases: ['allahabad'] },
  'Varanasi|Uttar Pradesh': { aliases: ['banaras', 'benares', 'kashi'] },
  'Ayodhya|Uttar Pradesh': { aliases: ['faizabad'] },
  'Noida|Uttar Pradesh': { keepStandalone: true, aliases: ['gautam buddha nagar'] },
  'Greater Noida|Uttar Pradesh': { code: '274823', aliases: ['gnida'] },
  'Mathura|Uttar Pradesh': { code: '249052', aliases: ['mathura vrindavan'] },
  // Uttarakhand
  'Haldwani|Uttarakhand': { code: '248459', aliases: ['haldwani cumkathgodam', 'haldwani kathgodam'] },
  // West Bengal
  'Kolkata|West Bengal': { aliases: ['calcutta'] },
  'Bardhaman|West Bengal': { code: '250038', aliases: ['burdwan', 'purba bardhaman'] },
  // Union territories
  'New Delhi|Delhi': { code: '276447', aliases: ['ndmc'] },
  'Delhi|Delhi': { keepStandalone: true, aliases: ['nct of delhi'] },
  'Puducherry|Puducherry': { code: '253094', aliases: ['pondicherry'] },
  'Srinagar|Jammu and Kashmir': { code: '248156' },
  'Jammu|Jammu and Kashmir': { code: '248194' },
  'Kavaratti|Lakshadweep': { keepStandalone: true },
  // Haryana
  'Gurugram|Haryana': { aliases: ['gurgaon'] },
})

// Official LGD codes that represent split municipal bodies or aliases we do not want duplicating a standalone seeded city.
export const SKIP_LOCALBODY_CODES = new Set([
  // Arunachal/Karnataka duplicate town panchayat entries with identical name & state as the matched municipal corporation
  '249701', // Itanagar Town Panchayat (covered by 276621 Municipal Corporation)
  '251842', // Vijayapura Town Municipal Council (keep 251993 City Corporation for seeded Vijayapura; wait — if we want both, rename later)
])
