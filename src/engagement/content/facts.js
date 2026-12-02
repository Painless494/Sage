// ============================================================
// Built-in "Did you know?" facts. Each one is a well-documented, widely verifiable fact,
// phrased cautiously where the exact figure or origin is debated. Local, no AI.
// Format: [category, text, source note (optional)]. Ids come from position (f001, …):
// ADD NEW ITEMS AT THE END. Please keep every addition verifiable.
// Categories: history, science, geography, economics, language, technology, psychology,
//             military_history, political_systems, general
// ============================================================
module.exports = [
  // --- history ---
  ['history', 'Cleopatra lived closer in time to the Moon landing (1969) than to the building of the Great Pyramid of Giza, which was completed roughly 2,500 years before her birth.', 'Dates: Great Pyramid c. 2560 BC; Cleopatra born 69 BC'],
  ['history', 'Oxford University has been teaching since about 1096, which makes it older than the Aztec Empire, whose capital Tenochtitlan was founded in 1325.', 'Oxford teaching: evidence from 1096; Tenochtitlan: 1325'],
  ['history', 'The Hundred Years\' War between England and France lasted 116 years, from 1337 to 1453.', 'Standard historical dating'],
  ['history', 'The Anglo-Zanzibar War of 1896 is often described as the shortest war in recorded history; it lasted somewhere between 38 and 45 minutes.', 'Estimates vary slightly between sources'],
  ['history', 'Napoleon was not unusually short: he was around 5 ft 6 in to 5 ft 7 in in modern units, about average for a Frenchman of his time. The myth comes partly from the difference between French and English inches.', 'Widely accepted by historians'],
  ['history', 'Norse explorers reached North America around the year 1000, roughly 500 years before Columbus. Their settlement at L\'Anse aux Meadows in Newfoundland is a UNESCO World Heritage Site.', 'Archaeological evidence at L\'Anse aux Meadows'],

  // --- science ---
  ['science', 'Honey is remarkably resistant to spoilage: its low moisture and natural acidity make it hard for microbes to grow, so sealed honey can stay good for a very long time.', 'Well-established food science'],
  ['science', 'A day on Venus (one full rotation, about 243 Earth days) is longer than its year (one orbit of the Sun, about 225 Earth days).', 'NASA planetary data'],
  ['science', 'Octopuses have three hearts: two pump blood through the gills, and one pumps it around the rest of the body.', 'Standard marine biology'],
  ['science', 'Botanically, bananas are berries, while strawberries are not.', 'Botanical definition of a berry'],
  ['science', 'A bolt of lightning heats the air around it to roughly 30,000 kelvin, several times hotter than the surface of the Sun, which is around 5,800 kelvin.', 'Atmospheric physics'],
  ['science', 'Any two humans are about 99.9% identical in their DNA.', 'Human genome research'],
  ['science', 'Sharks are older than trees: the first sharks appeared more than 400 million years ago, while the earliest trees date to roughly 385 million years ago.', 'Fossil record'],
  ['science', 'Water can exist as ice, liquid and vapour all at once at its "triple point", at 0.01 °C and a very low pressure of about 612 pascals.', 'Physical chemistry'],

  // --- geography ---
  ['geography', 'Russia spans 11 time zones, more than any other country on a single contiguous landmass.', 'Official time-zone data'],
  ['geography', 'Canada has the longest coastline of any country in the world, at more than 200,000 kilometres including its islands.', 'Natural Resources Canada'],
  ['geography', 'Africa is the only continent that lies in all four hemispheres: northern, southern, eastern and western.', 'Geography fact'],
  ['geography', 'The shore of the Dead Sea is the lowest dry land on Earth, about 430 metres below sea level.', 'Surveyed elevation; the figure changes slowly as the sea shrinks'],
  ['geography', 'Indonesia is made up of more than 17,000 islands.', 'Indonesian government figures'],
  ['geography', 'Lake Baikal in Siberia is the deepest lake on Earth (about 1,640 metres) and holds roughly a fifth of the world\'s unfrozen fresh surface water.', 'Standard limnology references'],
  ['geography', 'Bolivia has two capitals: La Paz is the seat of government, and Sucre is the constitutional capital.', 'Bolivian constitution'],

  // --- economics ---
  ['economics', 'The 1944 Bretton Woods conference laid the groundwork for the International Monetary Fund and the World Bank.', 'Economic history'],
  ['economics', 'Adam Smith published "The Wealth of Nations" in 1776, the same year as the American Declaration of Independence.', 'Publication date'],
  ['economics', 'David Ricardo\'s theory of comparative advantage (1817) shows why countries can gain from trade even if one is better at producing everything.', 'Economic theory'],
  ['economics', 'At the height of Zimbabwe\'s hyperinflation, the central bank issued a 100-trillion-dollar banknote in January 2009.', 'Reserve Bank of Zimbabwe'],
  ['economics', 'Gresham\'s law is the observation that "bad money drives out good": when two kinds of money circulate at the same value, people spend the poorer one and hoard the better.', 'Monetary economics'],

  // --- language ---
  ['language', 'The word "quarantine" comes from the Italian "quaranta giorni", meaning "forty days", the period ships were held in port during plague outbreaks.', 'Etymology'],
  ['language', 'Papua New Guinea has more than 800 living languages, more than any other country.', 'Ethnologue'],
  ['language', 'The word "algorithm" comes from the name of the 9th-century Persian mathematician al-Khwarizmi.', 'Etymology'],
  ['language', 'American Sign Language is not signed English: it is a language of its own, with its own grammar and structure.', 'Linguistics'],
  ['language', 'The ampersand (&) was once taught as the 27th letter of the English alphabet.', 'Historical usage in schools'],

  // --- technology ---
  ['technology', 'In 1947 operators of the Harvard Mark II computer found a moth stuck in a relay and taped it into the logbook as "the first actual case of bug being found".', 'Smithsonian National Museum of American History'],
  ['technology', 'The first message ever sent over the ARPANET, in 1969, was meant to be "LOGIN"; the system crashed after the first two letters, so "LO" was all that arrived.', 'UCLA/SRI records'],
  ['technology', 'The world\'s first website went live in 1991 at CERN, created by Tim Berners-Lee.', 'CERN'],
  ['technology', 'Moore\'s law is Gordon Moore\'s 1965 observation that the number of transistors on a chip doubles at a regular interval; it guided the chip industry for decades.', 'Intel history'],
  ['technology', 'GPS satellites must correct for relativity: their clocks run slightly fast compared with clocks on the ground, and without the correction positions would drift by kilometres each day.', 'Physics of GPS'],

  // --- psychology ---
  ['psychology', 'Confirmation bias is the tendency to notice and remember information that supports what we already believe, and to overlook what contradicts it.', 'Cognitive psychology'],
  ['psychology', 'The anchoring effect means the first number we hear (a price, an estimate) strongly shapes the numbers we consider afterwards.', 'Tversky & Kahneman, 1974'],
  ['psychology', 'The sunk-cost fallacy is continuing something only because of what has already been invested, rather than what the future will bring.', 'Behavioural economics'],
  ['psychology', 'The term "groupthink" was popularised by psychologist Irving Janis in 1972 to describe how cohesive groups can make poor decisions by suppressing dissent.', 'Janis, 1972'],
  ['psychology', 'The Hawthorne effect is the tendency for people to change their behaviour simply because they know they are being observed.', 'Industrial psychology'],

  // --- military_history ---
  ['military_history', 'At the Battle of Thermopylae in 480 BC, a small Greek force led by 300 Spartans (alongside several thousand allies) delayed a vastly larger Persian army for several days.', 'Herodotus'],
  ['military_history', 'In 218 BC, the Carthaginian general Hannibal crossed the Alps with an army that included war elephants to invade Roman Italy.', 'Polybius, Livy'],
  ['military_history', 'D-Day, the Allied landings in Normandy, took place on 6 June 1944 and involved the largest seaborne invasion in history.', 'Operation Overlord'],
  ['military_history', 'The Zimmermann Telegram, intercepted and decoded by British intelligence in 1917, helped push the United States into the First World War.', 'Intelligence history'],
  ['military_history', 'Sun Tzu\'s "The Art of War" is traditionally attributed to a Chinese strategist of the 5th century BC, and is still studied in military academies and business schools.', 'Traditional attribution; the exact dating is debated'],
  ['military_history', 'The 1962 Cuban Missile Crisis lasted 13 days and was resolved through a mix of public pressure and secret back-channel diplomacy.', 'Cold War history'],

  // --- political_systems ---
  ['political_systems', 'Switzerland holds national referendums several times a year, making it one of the world\'s most prominent examples of direct democracy.', 'Swiss Federal Chancellery'],
  ['political_systems', 'Cleisthenes\' reforms in Athens around 508 BC are often called the birth of democracy; citizens voted directly on laws instead of through representatives.', 'Classical history'],
  ['political_systems', 'Montesquieu laid out the idea of separating governmental powers into legislative, executive and judicial branches in "The Spirit of the Laws" (1748).', 'Political philosophy'],
  ['political_systems', 'The word "veto" is Latin for "I forbid"; it comes from the powers of Roman tribunes to block decisions of the Senate.', 'Etymology and Roman history'],
  ['political_systems', 'In ancient Athens citizens could vote to exile a person for ten years by scratching a name on a piece of pottery (an "ostrakon"): this is where "ostracism" comes from.', 'Classical history'],
  ['political_systems', 'The Holy Roman Empire\'s emperor was chosen by a small group of prince-electors rather than inheriting the throne automatically.', 'European history'],

  // --- general ---
  ['general', 'The Eiffel Tower can grow by up to about 15 centimetres in summer, because its iron expands in the heat.', 'Thermal expansion; measured by the tower\'s operators'],
  ['general', 'Mount Everest\'s officially recognised height is 8,848.86 metres, as jointly announced by Nepal and China in 2020.', 'Joint survey, 2020'],
  ['general', 'The human brain makes up about 2% of body weight but uses roughly 20% of the body\'s energy.', 'Neuroscience'],
  ['general', 'Wombats produce cube-shaped droppings, which help them mark territory without rolling away.', 'Fluid-dynamics research on wombat digestion'],
  ['general', 'A group of crows is traditionally called a "murder".', 'English collective noun']
];
