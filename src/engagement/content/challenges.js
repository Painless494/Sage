// ============================================================
// Built-in Daily Brain Challenge questions. Curated, self-contained, locally stored.
// Every answer is checked against `answers` (typed answers) or against `choices[0]`
// (multiple choice; the order is shuffled when posted). Ids come from position
// (c001, c002, …): ADD NEW ITEMS AT THE END.
//
// Categories: logic, riddle, math, lateral, general, history, geography, science, pnw, strategy
// There are intentionally NO Politics & War or TUN questions here: those depend on the
// current rules and on TUN's own records, so only your admins can vouch for them. Add
// them with /engage content add (or import a file) and they join the rotation.
// ============================================================
module.exports = [
  // --- riddles ---
  { category: 'riddle', difficulty: 'easy', question: 'What has keys but cannot open locks?', answers: ['piano', 'a piano', 'keyboard', 'a keyboard'], explanation: 'A piano (or a keyboard) has keys, but none of them open anything.' },
  { category: 'riddle', difficulty: 'easy', question: 'What gets wetter the more it dries?', answers: ['towel', 'a towel'], explanation: 'A towel: the more it dries things, the wetter it gets.' },
  { category: 'riddle', difficulty: 'medium', question: 'I speak without a mouth and hear without ears. I have no body, but I come alive with the wind. What am I?', answers: ['echo', 'an echo'], explanation: 'An echo repeats sound without a mouth and "hears" without ears.' },
  { category: 'riddle', difficulty: 'easy', question: 'What has to be broken before you can use it?', answers: ['egg', 'an egg'], explanation: 'An egg must be cracked open before you can cook with it.' },
  { category: 'riddle', difficulty: 'medium', question: 'The more of me you take, the more you leave behind. What am I?', answers: ['footsteps', 'footprints', 'steps', 'footstep', 'footprint'], explanation: 'Footsteps: every step you take leaves another behind.' },
  { category: 'riddle', difficulty: 'medium', question: 'What can travel around the world while staying in a corner?', answers: ['stamp', 'a stamp', 'postage stamp', 'a postage stamp'], explanation: 'A postage stamp sits in the corner of an envelope while it travels.' },
  { category: 'riddle', difficulty: 'hard', question: 'What comes once in a minute, twice in a moment, but never in a thousand years?', answers: ['m', 'the letter m', 'letter m'], explanation: 'The letter M: it appears once in "minute", twice in "moment", and not at all in "a thousand years".' },
  { category: 'riddle', difficulty: 'easy', question: 'What has hands but cannot clap?', answers: ['clock', 'a clock', 'watch', 'a watch'], explanation: 'A clock has hands, but it cannot clap them.' },
  { category: 'riddle', difficulty: 'easy', question: 'What is full of holes but still holds water?', answers: ['sponge', 'a sponge'], explanation: 'A sponge is full of holes yet soaks up and holds water.' },
  { category: 'riddle', difficulty: 'easy', question: 'What can you catch but not throw?', answers: ['cold', 'a cold'], explanation: 'A cold: you can catch one, but you cannot throw it.' },
  { category: 'riddle', difficulty: 'medium', question: 'What goes up but never comes back down?', answers: ['age', 'your age'], explanation: 'Your age only ever goes up.' },
  { category: 'riddle', difficulty: 'hard', question: 'Forward I am heavy, backward I am not. What am I?', answers: ['ton', 'a ton'], explanation: '"Ton" is heavy; spelled backward it is "not".' },
  { category: 'riddle', difficulty: 'easy', question: 'What has a head and a tail but no body?', answers: ['coin', 'a coin'], explanation: 'A coin has a head side and a tail side, but no body.' },
  { category: 'riddle', difficulty: 'medium', question: 'What begins with T, ends with T, and has T inside it?', answers: ['teapot', 'a teapot'], explanation: 'A teapot: it begins with T, ends with T, and holds tea.' },
  { category: 'riddle', difficulty: 'hard', question: 'What word becomes shorter when you add two letters to it?', answers: ['short', 'the word short'], explanation: '"Short" plus "er" makes "shorter".' },

  // --- maths ---
  { category: 'math', difficulty: 'easy', question: 'What is 15% of 240?', answers: ['36'], explanation: '10% of 240 is 24 and 5% is 12, so 15% is 36.' },
  { category: 'math', difficulty: 'medium', question: 'What comes next in the sequence: 2, 6, 12, 20, 30, ?', answers: ['42'], explanation: 'The gaps grow by 2 each time (+4, +6, +8, +10), so the next gap is +12 and the answer is 42.' },
  { category: 'math', difficulty: 'hard', question: 'A bat and a ball cost 110 cents together. The bat costs 100 cents more than the ball. How many cents does the ball cost?', answers: ['5', '5 cents', 'five'], explanation: 'The ball costs 5 cents and the bat 105 cents: together 110, and the difference is 100.' },
  { category: 'math', difficulty: 'easy', question: 'How many minutes are there in one day?', answers: ['1440'], explanation: '24 hours × 60 minutes = 1,440.' },
  { category: 'math', difficulty: 'medium', question: 'What is the sum of all whole numbers from 1 to 100?', answers: ['5050'], explanation: 'Pair them up: 1+100, 2+99 … gives 50 pairs of 101, which is 5,050.' },
  { category: 'math', difficulty: 'hard', question: 'If 5 machines make 5 widgets in 5 minutes, how many minutes do 100 machines need to make 100 widgets?', answers: ['5', '5 minutes', 'five'], explanation: 'Each machine makes one widget in 5 minutes, so 100 machines make 100 widgets in the same 5 minutes.' },
  { category: 'math', difficulty: 'medium', question: 'What is the smallest prime number greater than 50?', answers: ['53'], explanation: '51 = 3×17, 52 is even, and 53 has no divisors other than 1 and itself.' },
  { category: 'math', difficulty: 'easy', question: 'What is 7 × 8 + 6 ÷ 2?', answers: ['59'], explanation: 'Multiplication and division come first: 56 + 3 = 59.' },
  { category: 'math', difficulty: 'medium', question: 'What comes next: 1, 1, 2, 3, 5, 8, 13, ?', answers: ['21'], explanation: 'This is the Fibonacci sequence: each number is the sum of the previous two (8 + 13 = 21).' },
  { category: 'math', difficulty: 'easy', question: 'How many edges does a cube have?', answers: ['12', 'twelve'], explanation: 'A cube has 12 edges (4 on the top, 4 on the bottom, 4 vertical).' },
  { category: 'math', difficulty: 'easy', question: 'What is 2 to the power of 10?', answers: ['1024'], explanation: '2^10 = 1,024.' },
  { category: 'math', difficulty: 'easy', question: 'In degrees, what is the sum of the interior angles of any triangle?', answers: ['180', '180 degrees'], explanation: 'The interior angles of every flat triangle add up to 180°.' },
  { category: 'math', difficulty: 'medium', question: 'A farmer has 17 sheep. All but 9 run away. How many sheep does the farmer have left?', answers: ['9', 'nine'], explanation: '"All but 9" means 9 stay, so 9 are left.' },

  // --- lateral thinking (multiple choice; the correct answer is listed first) ---
  { category: 'lateral', difficulty: 'medium', question: 'A man pushes his car to a hotel and tells the owner he is bankrupt. What is he doing?', choices: ['Playing Monopoly', 'Escaping creditors', 'Selling the car', 'Rehearsing a play'], explanation: 'He is playing Monopoly: he landed on a hotel and cannot pay.' },
  { category: 'lateral', difficulty: 'hard', question: 'A woman photographs her husband, develops the film, then hangs the picture to dry. Minutes later they enjoy dinner together. Why is nobody harmed?', choices: ['She is a photographer: "shooting", "developing" and "hanging" refer to photographs', 'It was a stage trick', 'It was all a dream', 'The husband was a statue'], explanation: 'It is a play on words: shooting a photo, developing film and hanging it up to dry.' },
  { category: 'lateral', difficulty: 'easy', question: 'Which is heavier: a kilogram of feathers or a kilogram of steel?', choices: ['Neither: they weigh the same', 'The steel', 'The feathers', 'It depends on the weather'], explanation: 'A kilogram is a kilogram, whatever it is made of.' },
  { category: 'lateral', difficulty: 'medium', question: 'How can you drop a raw egg onto a concrete floor without cracking it?', choices: ['Concrete floors are very hard to crack', 'Wrap it in a towel', 'Drop it very slowly', 'Freeze it first'], explanation: 'The egg will not crack the floor: concrete is very hard to crack.' },
  { category: 'lateral', difficulty: 'medium', question: 'A rooster lays an egg on the very top of a barn roof. Which way does the egg roll?', choices: ['Neither: roosters do not lay eggs', 'Left', 'Right', 'Straight down'], explanation: 'Roosters do not lay eggs; hens do.' },
  { category: 'lateral', difficulty: 'easy', question: 'Before Mount Everest was discovered, what was the tallest mountain on Earth?', choices: ['Mount Everest', 'K2', 'Mont Blanc', 'Kilimanjaro'], explanation: 'It was Everest all along: humans simply had not measured it yet.' },
  { category: 'lateral', difficulty: 'hard', question: 'A man lives on the 10th floor. He rides the lift down every morning. Coming home he rides to the 7th floor and walks the rest, unless it is raining or someone is with him. Why?', choices: ['He cannot reach the button for the 10th floor, but can use an umbrella to press it when it rains', 'He enjoys exercise', 'The lift skips floors', 'He is afraid of heights'], explanation: 'He is too short to reach the top button. With an umbrella, or with a companion to press it, he can ride all the way.' },

  // --- logic ---
  { category: 'logic', difficulty: 'hard', question: 'Three boxes are labelled "Apples", "Oranges" and "Mixed", but every label is wrong. You may take one fruit out of ONE box. Which box do you pick from to work out all three?', choices: ['The one labelled "Mixed"', 'The one labelled "Apples"', 'The one labelled "Oranges"', 'It cannot be done'], explanation: 'The "Mixed" box cannot really be mixed, so it holds only one fruit type. Its fruit reveals that box, and the other two follow because every label is wrong.' },
  { category: 'logic', difficulty: 'easy', question: 'All Bloops are Razzies, and all Razzies are Lazzies. Are all Bloops definitely Lazzies?', choices: ['Yes', 'No', 'Only some of them', 'Cannot be determined'], explanation: 'Every Bloop is a Razzie and every Razzie is a Lazzie, so every Bloop is a Lazzie.' },
  { category: 'logic', difficulty: 'easy', question: 'Anna is taller than Ben. Ben is taller than Chloe. Who is the shortest?', answers: ['chloe'], explanation: 'Anna > Ben > Chloe, so Chloe is the shortest.' },
  { category: 'logic', difficulty: 'hard', question: 'Three light switches are outside a closed room. One controls a bulb inside. You may enter the room once. How can you tell which switch it is?', choices: ['Turn one on for a few minutes, switch it off, turn another on, then go in: lit = the one that is on, warm = the first, cold = the third', 'Turn all three on at once', 'Ask someone inside', 'It is impossible'], explanation: 'Heat is the trick: a bulb that is off but warm was the first switch.' },
  { category: 'logic', difficulty: 'hard', question: 'Two ropes each burn in exactly one hour, but burn unevenly. How can you measure 45 minutes?', choices: ['Light rope A at both ends and rope B at one end; when A burns out (30 min), light B\'s other end (15 more min)', 'Cut each rope in half', 'Light both ropes at one end', 'Burn rope A twice'], explanation: 'A lit at both ends burns out in 30 minutes; that leaves B with 30 minutes of burn, and lighting its other end halves that to 15.' },

  // --- strategic reasoning ---
  { category: 'strategy', difficulty: 'hard', question: 'There are 21 stones. Two players take turns removing 1, 2 or 3 stones. Whoever takes the LAST stone wins. You go first. How many stones should you take to guarantee a win?', answers: ['1', 'one'], explanation: 'Leave a multiple of 4 (20) and keep restoring it: whatever your opponent takes (n), you take 4 − n.' },
  { category: 'strategy', difficulty: 'medium', question: 'In the classic prisoner\'s dilemma, what is the dominant strategy for a purely self-interested prisoner?', choices: ['Betray the other prisoner', 'Stay silent', 'Flip a coin', 'Confess only if the other does'], explanation: 'Betraying gives a better personal outcome whatever the other does, even though mutual silence would be better for both.' },
  { category: 'strategy', difficulty: 'easy', question: 'In chess, which piece can only move diagonally?', answers: ['bishop', 'the bishop'], explanation: 'The bishop moves diagonally, any number of squares.' },

  // --- geography ---
  { category: 'geography', difficulty: 'easy', question: 'What is the capital city of Australia?', answers: ['canberra'], explanation: 'Canberra, not Sydney or Melbourne, is Australia\'s capital.' },
  { category: 'geography', difficulty: 'easy', question: 'Which river flows through Cairo?', answers: ['nile', 'the nile', 'river nile', 'nile river'], explanation: 'The Nile flows through Cairo on its way to the Mediterranean.' },
  { category: 'geography', difficulty: 'easy', question: 'Which country is the largest in the world by land area?', answers: ['russia', 'russian federation'], explanation: 'Russia, at about 17 million square kilometres.' },
  { category: 'geography', difficulty: 'easy', question: 'Which is the smallest country in the world by area?', answers: ['vatican city', 'vatican', 'the vatican', 'holy see'], explanation: 'Vatican City, at roughly 0.44 square kilometres.' },
  { category: 'geography', difficulty: 'easy', question: 'What is the capital city of Canada?', answers: ['ottawa'], explanation: 'Ottawa, in Ontario, is Canada\'s capital.' },
  { category: 'geography', difficulty: 'easy', question: 'Which is the largest ocean on Earth?', answers: ['pacific', 'pacific ocean', 'the pacific'], explanation: 'The Pacific Ocean covers about a third of the planet\'s surface.' },
  { category: 'geography', difficulty: 'medium', question: 'Mount Kilimanjaro, the highest mountain in Africa, is located in which country?', answers: ['tanzania'], explanation: 'Kilimanjaro rises in northern Tanzania.' },
  { category: 'geography', difficulty: 'medium', question: 'What is the capital city of Brazil?', answers: ['brasilia'], explanation: 'Brasília, a planned city inaugurated in 1960, replaced Rio de Janeiro as capital.' },
  { category: 'geography', difficulty: 'medium', question: 'Which continent has the most countries?', answers: ['africa'], explanation: 'Africa has 54 recognised countries, more than any other continent.' },
  { category: 'geography', difficulty: 'medium', question: 'Which strait separates Spain from Morocco at the entrance to the Mediterranean?', answers: ['gibraltar', 'strait of gibraltar', 'the strait of gibraltar'], explanation: 'The Strait of Gibraltar is only about 14 kilometres wide at its narrowest.' },

  // --- history ---
  { category: 'history', difficulty: 'easy', question: 'In which year did the Berlin Wall fall?', answers: ['1989'], explanation: 'The Berlin Wall fell on 9 November 1989.' },
  { category: 'history', difficulty: 'easy', question: 'Who was the first President of the United States?', answers: ['george washington', 'washington'], explanation: 'George Washington served as the first President from 1789 to 1797.' },
  { category: 'history', difficulty: 'easy', question: 'Which ancient civilisation built Machu Picchu?', answers: ['inca', 'the inca', 'incas', 'the incas'], explanation: 'Machu Picchu was built by the Inca in the 15th century.' },
  { category: 'history', difficulty: 'easy', question: 'In which year did the Second World War end?', answers: ['1945'], explanation: 'The war ended in 1945: in Europe in May, and in Asia in September.' },
  { category: 'history', difficulty: 'medium', question: 'In which year was the Magna Carta sealed by King John of England?', answers: ['1215'], explanation: 'The Magna Carta was sealed at Runnymede in June 1215.' },
  { category: 'history', difficulty: 'medium', question: 'Who was the first emperor of Rome?', answers: ['augustus', 'octavian', 'caesar augustus'], explanation: 'Augustus (formerly Octavian) became the first Roman emperor in 27 BC.' },
  { category: 'history', difficulty: 'hard', question: 'Which 1648 treaties ended the Thirty Years\' War and are often cited as the origin of the modern system of sovereign states?', answers: ['peace of westphalia', 'westphalia', 'treaty of westphalia', 'treaties of westphalia', 'westphalian peace'], explanation: 'The Peace of Westphalia (1648) ended the war and is widely credited with establishing the principle of state sovereignty.' },
  { category: 'history', difficulty: 'medium', question: 'Which empire was ruled by Suleiman the Magnificent?', answers: ['ottoman', 'ottoman empire', 'the ottoman empire'], explanation: 'Suleiman the Magnificent ruled the Ottoman Empire from 1520 to 1566, at its peak.' },

  // --- science ---
  { category: 'science', difficulty: 'easy', question: 'What is the chemical symbol for gold?', answers: ['au'], explanation: 'Au comes from the Latin "aurum".' },
  { category: 'science', difficulty: 'easy', question: 'Which planet is closest to the Sun?', answers: ['mercury'], explanation: 'Mercury orbits closest to the Sun.' },
  { category: 'science', difficulty: 'easy', question: 'What is the hardest naturally occurring substance?', answers: ['diamond', 'a diamond'], explanation: 'Diamond is the hardest known natural material.' },
  { category: 'science', difficulty: 'medium', question: 'About how many minutes does sunlight take to reach Earth? Answer with the nearest whole number.', answers: ['8', 'eight'], explanation: 'Sunlight takes about 8 minutes and 20 seconds to travel the roughly 150 million kilometres to Earth.' },
  { category: 'science', difficulty: 'easy', question: 'Which part of the cell is known as its "powerhouse"?', answers: ['mitochondria', 'mitochondrion', 'the mitochondria', 'the mitochondrion'], explanation: 'Mitochondria produce most of the cell\'s usable energy (ATP).' },
  { category: 'science', difficulty: 'medium', question: 'Which gas makes up most of Earth\'s atmosphere?', answers: ['nitrogen'], explanation: 'About 78% of the atmosphere is nitrogen; oxygen is roughly 21%.' },
  { category: 'science', difficulty: 'medium', question: 'How many bones does an adult human body have?', answers: ['206'], explanation: 'An adult has 206 bones; babies are born with around 300 that fuse over time.' }
];
