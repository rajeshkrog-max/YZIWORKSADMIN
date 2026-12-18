// Seeded city list (spec 0010 AC-1): every state and union territory capital and the larger Indian cities,
// with their state. The migration 20261205000000_seed_cities is generated from this list by
// scripts/gen-city-seed.mjs; slugs come from tagSlug(label) so they match cities created by imports.
export const INDIAN_CITIES = [
  // Andhra Pradesh
  ['Visakhapatnam', 'Andhra Pradesh'], ['Vijayawada', 'Andhra Pradesh'], ['Guntur', 'Andhra Pradesh'], ['Nellore', 'Andhra Pradesh'],
  ['Kurnool', 'Andhra Pradesh'], ['Tirupati', 'Andhra Pradesh'], ['Rajahmundry', 'Andhra Pradesh'], ['Kakinada', 'Andhra Pradesh'],
  ['Kadapa', 'Andhra Pradesh'], ['Anantapur', 'Andhra Pradesh'], ['Amaravati', 'Andhra Pradesh'],
  // Arunachal Pradesh
  ['Itanagar', 'Arunachal Pradesh'],
  // Assam
  ['Guwahati', 'Assam'], ['Dispur', 'Assam'], ['Silchar', 'Assam'], ['Dibrugarh', 'Assam'], ['Jorhat', 'Assam'],
  // Bihar
  ['Patna', 'Bihar'], ['Gaya', 'Bihar'], ['Bhagalpur', 'Bihar'], ['Muzaffarpur', 'Bihar'], ['Darbhanga', 'Bihar'], ['Purnia', 'Bihar'],
  // Chhattisgarh
  ['Raipur', 'Chhattisgarh'], ['Bhilai', 'Chhattisgarh'], ['Bilaspur', 'Chhattisgarh'], ['Korba', 'Chhattisgarh'], ['Durg', 'Chhattisgarh'],
  ['Rajnandgaon', 'Chhattisgarh'], ['Naya Raipur', 'Chhattisgarh'],
  // Goa
  ['Panaji', 'Goa'], ['Margao', 'Goa'], ['Vasco da Gama', 'Goa'],
  // Gujarat
  ['Ahmedabad', 'Gujarat'], ['Surat', 'Gujarat'], ['Vadodara', 'Gujarat'], ['Rajkot', 'Gujarat'], ['Bhavnagar', 'Gujarat'],
  ['Jamnagar', 'Gujarat'], ['Gandhinagar', 'Gujarat'], ['Junagadh', 'Gujarat'], ['Anand', 'Gujarat'], ['Nadiad', 'Gujarat'],
  ['Bharuch', 'Gujarat'], ['Vapi', 'Gujarat'], ['Gandhidham', 'Gujarat'], ['Morbi', 'Gujarat'], ['Mehsana', 'Gujarat'],
  // Haryana
  ['Gurugram', 'Haryana'], ['Faridabad', 'Haryana'], ['Panipat', 'Haryana'], ['Ambala', 'Haryana'], ['Hisar', 'Haryana'],
  ['Rohtak', 'Haryana'], ['Karnal', 'Haryana'], ['Sonipat', 'Haryana'], ['Panchkula', 'Haryana'], ['Yamunanagar', 'Haryana'],
  // Himachal Pradesh
  ['Shimla', 'Himachal Pradesh'], ['Dharamshala', 'Himachal Pradesh'], ['Mandi', 'Himachal Pradesh'], ['Solan', 'Himachal Pradesh'],
  // Jharkhand
  ['Ranchi', 'Jharkhand'], ['Jamshedpur', 'Jharkhand'], ['Dhanbad', 'Jharkhand'], ['Bokaro Steel City', 'Jharkhand'], ['Hazaribagh', 'Jharkhand'],
  ['Deoghar', 'Jharkhand'],
  // Karnataka
  ['Bengaluru', 'Karnataka'], ['Mysuru', 'Karnataka'], ['Mangaluru', 'Karnataka'], ['Hubballi', 'Karnataka'], ['Dharwad', 'Karnataka'],
  ['Belagavi', 'Karnataka'], ['Kalaburagi', 'Karnataka'], ['Davanagere', 'Karnataka'], ['Ballari', 'Karnataka'], ['Shivamogga', 'Karnataka'],
  ['Tumakuru', 'Karnataka'], ['Udupi', 'Karnataka'], ['Vijayapura', 'Karnataka'],
  // Kerala
  ['Thiruvananthapuram', 'Kerala'], ['Kochi', 'Kerala'], ['Kozhikode', 'Kerala'], ['Thrissur', 'Kerala'], ['Kollam', 'Kerala'],
  ['Kannur', 'Kerala'], ['Alappuzha', 'Kerala'], ['Palakkad', 'Kerala'], ['Kottayam', 'Kerala'], ['Malappuram', 'Kerala'],
  // Madhya Pradesh
  ['Bhopal', 'Madhya Pradesh'], ['Indore', 'Madhya Pradesh'], ['Jabalpur', 'Madhya Pradesh'], ['Gwalior', 'Madhya Pradesh'],
  ['Ujjain', 'Madhya Pradesh'], ['Sagar', 'Madhya Pradesh'], ['Satna', 'Madhya Pradesh'], ['Rewa', 'Madhya Pradesh'], ['Ratlam', 'Madhya Pradesh'],
  ['Dewas', 'Madhya Pradesh'],
  // Maharashtra
  ['Mumbai', 'Maharashtra'], ['Pune', 'Maharashtra'], ['Nagpur', 'Maharashtra'], ['Thane', 'Maharashtra'], ['Nashik', 'Maharashtra'],
  ['Navi Mumbai', 'Maharashtra'], ['Aurangabad', 'Maharashtra'], ['Solapur', 'Maharashtra'], ['Kolhapur', 'Maharashtra'],
  ['Amravati', 'Maharashtra'], ['Vasai-Virar', 'Maharashtra'], ['Kalyan-Dombivli', 'Maharashtra'], ['Pimpri-Chinchwad', 'Maharashtra'],
  ['Sangli', 'Maharashtra'], ['Jalgaon', 'Maharashtra'], ['Akola', 'Maharashtra'], ['Latur', 'Maharashtra'], ['Ahmednagar', 'Maharashtra'],
  ['Nanded', 'Maharashtra'], ['Satara', 'Maharashtra'], ['Chandrapur', 'Maharashtra'], ['Bhiwandi', 'Maharashtra'], ['Panvel', 'Maharashtra'],
  ['Wardha', 'Maharashtra'], ['Ratnagiri', 'Maharashtra'],
  // Manipur, Meghalaya, Mizoram, Nagaland
  ['Imphal', 'Manipur'], ['Shillong', 'Meghalaya'], ['Aizawl', 'Mizoram'], ['Kohima', 'Nagaland'], ['Dimapur', 'Nagaland'],
  // Odisha
  ['Bhubaneswar', 'Odisha'], ['Cuttack', 'Odisha'], ['Rourkela', 'Odisha'], ['Berhampur', 'Odisha'], ['Sambalpur', 'Odisha'], ['Puri', 'Odisha'],
  // Punjab
  ['Ludhiana', 'Punjab'], ['Amritsar', 'Punjab'], ['Jalandhar', 'Punjab'], ['Patiala', 'Punjab'], ['Bathinda', 'Punjab'], ['Mohali', 'Punjab'],
  ['Pathankot', 'Punjab'],
  // Rajasthan
  ['Jaipur', 'Rajasthan'], ['Jodhpur', 'Rajasthan'], ['Kota', 'Rajasthan'], ['Bikaner', 'Rajasthan'], ['Ajmer', 'Rajasthan'],
  ['Udaipur', 'Rajasthan'], ['Bhilwara', 'Rajasthan'], ['Alwar', 'Rajasthan'], ['Sikar', 'Rajasthan'], ['Bharatpur', 'Rajasthan'],
  // Sikkim
  ['Gangtok', 'Sikkim'],
  // Tamil Nadu
  ['Chennai', 'Tamil Nadu'], ['Coimbatore', 'Tamil Nadu'], ['Madurai', 'Tamil Nadu'], ['Tiruchirappalli', 'Tamil Nadu'], ['Salem', 'Tamil Nadu'],
  ['Tirunelveli', 'Tamil Nadu'], ['Tiruppur', 'Tamil Nadu'], ['Vellore', 'Tamil Nadu'], ['Erode', 'Tamil Nadu'], ['Thoothukudi', 'Tamil Nadu'],
  ['Thanjavur', 'Tamil Nadu'], ['Hosur', 'Tamil Nadu'], ['Dindigul', 'Tamil Nadu'], ['Nagercoil', 'Tamil Nadu'],
  // Telangana
  ['Hyderabad', 'Telangana'], ['Warangal', 'Telangana'], ['Nizamabad', 'Telangana'], ['Karimnagar', 'Telangana'], ['Khammam', 'Telangana'],
  ['Secunderabad', 'Telangana'],
  // Tripura
  ['Agartala', 'Tripura'],
  // Uttar Pradesh
  ['Lucknow', 'Uttar Pradesh'], ['Kanpur', 'Uttar Pradesh'], ['Ghaziabad', 'Uttar Pradesh'], ['Agra', 'Uttar Pradesh'], ['Varanasi', 'Uttar Pradesh'],
  ['Meerut', 'Uttar Pradesh'], ['Prayagraj', 'Uttar Pradesh'], ['Bareilly', 'Uttar Pradesh'], ['Aligarh', 'Uttar Pradesh'], ['Moradabad', 'Uttar Pradesh'],
  ['Saharanpur', 'Uttar Pradesh'], ['Gorakhpur', 'Uttar Pradesh'], ['Noida', 'Uttar Pradesh'], ['Greater Noida', 'Uttar Pradesh'],
  ['Firozabad', 'Uttar Pradesh'], ['Jhansi', 'Uttar Pradesh'], ['Mathura', 'Uttar Pradesh'], ['Ayodhya', 'Uttar Pradesh'],
  ['Muzaffarnagar', 'Uttar Pradesh'], ['Shahjahanpur', 'Uttar Pradesh'],
  // Uttarakhand
  ['Dehradun', 'Uttarakhand'], ['Haridwar', 'Uttarakhand'], ['Roorkee', 'Uttarakhand'], ['Haldwani', 'Uttarakhand'], ['Rishikesh', 'Uttarakhand'],
  // West Bengal
  ['Kolkata', 'West Bengal'], ['Howrah', 'West Bengal'], ['Durgapur', 'West Bengal'], ['Asansol', 'West Bengal'], ['Siliguri', 'West Bengal'],
  ['Kharagpur', 'West Bengal'], ['Bardhaman', 'West Bengal'], ['Haldia', 'West Bengal'],
  // Union territories
  ['New Delhi', 'Delhi'], ['Delhi', 'Delhi'], ['Chandigarh', 'Chandigarh'], ['Puducherry', 'Puducherry'], ['Srinagar', 'Jammu and Kashmir'],
  ['Jammu', 'Jammu and Kashmir'], ['Leh', 'Ladakh'], ['Port Blair', 'Andaman and Nicobar Islands'], ['Kavaratti', 'Lakshadweep'],
  ['Daman', 'Dadra and Nagar Haveli and Daman and Diu'], ['Silvassa', 'Dadra and Nagar Haveli and Daman and Diu'],
]
