// Board, color groups and cards for Anime Estates.
// Property names reference anime characters (names only, no artwork).

export const GROUPS = {
  brown:    { name: 'Spy x Family',      color: '#8a5a3c', house: 50 },
  sky:      { name: 'Dragon Ball',       color: '#5ec8f2', house: 50 },
  pink:     { name: 'My Hero Academia',  color: '#e0559b', house: 100 },
  orange:   { name: 'Demon Slayer',      color: '#f28c28', house: 100 },
  red:      { name: 'Naruto',            color: '#e23b3b', house: 150 },
  yellow:   { name: 'Jujutsu Kaisen',    color: '#f2cf1d', house: 150 },
  green:    { name: 'Attack on Titan',   color: '#2fa65a', house: 200 },
  navy:     { name: 'One Piece',         color: '#2b4bb8', house: 200 },
};

const P = (name, group, price, rent) => ({ type: 'prop', name, group, price, rent });
const R = (name) => ({ type: 'rail', name, price: 200 });
const U = (name) => ({ type: 'util', name, price: 150 });

export const BOARD = [
  { type: 'go', name: 'GO' },
  P('Anya', 'brown', 60, [2, 10, 30, 90, 160, 250]),
  { type: 'chest', name: 'Guild Fund' },
  P('Loid', 'brown', 60, [4, 20, 60, 180, 320, 450]),
  { type: 'tax', name: 'Income Tax', amount: 200 },
  R('Going Merry'),
  P('Goku', 'sky', 100, [6, 30, 90, 270, 400, 550]),
  { type: 'chance', name: 'Plot Twist' },
  P('Vegeta', 'sky', 100, [6, 30, 90, 270, 400, 550]),
  P('Piccolo', 'sky', 120, [8, 40, 100, 300, 450, 600]),
  { type: 'jail', name: 'Jail' },
  P('Deku', 'pink', 140, [10, 50, 150, 450, 625, 750]),
  U('Chakra Plant'),
  P('Bakugo', 'pink', 140, [10, 50, 150, 450, 625, 750]),
  P('Todoroki', 'pink', 160, [12, 60, 180, 500, 700, 900]),
  R('Flying Nimbus'),
  P('Tanjiro', 'orange', 180, [14, 70, 200, 550, 750, 950]),
  { type: 'chest', name: 'Guild Fund' },
  P('Nezuko', 'orange', 180, [14, 70, 200, 550, 750, 950]),
  P('Rengoku', 'orange', 200, [16, 80, 220, 600, 800, 1000]),
  { type: 'parking', name: 'Parking' },
  P('Naruto', 'red', 220, [18, 90, 250, 700, 875, 1050]),
  { type: 'chance', name: 'Plot Twist' },
  P('Sasuke', 'red', 220, [18, 90, 250, 700, 875, 1050]),
  P('Kakashi', 'red', 240, [20, 100, 300, 750, 925, 1100]),
  R('Mugen Train'),
  P('Itadori', 'yellow', 260, [22, 110, 330, 800, 975, 1150]),
  P('Megumi', 'yellow', 260, [22, 110, 330, 800, 975, 1150]),
  U('Cursed Energy'),
  P('Gojo', 'yellow', 280, [24, 120, 360, 850, 1025, 1200]),
  { type: 'gotojail', name: 'Go to Jail' },
  P('Eren', 'green', 300, [26, 130, 390, 900, 1100, 1275]),
  P('Mikasa', 'green', 300, [26, 130, 390, 900, 1100, 1275]),
  { type: 'chest', name: 'Guild Fund' },
  P('Levi', 'green', 320, [28, 150, 450, 1000, 1200, 1400]),
  R('Thousand Sunny'),
  { type: 'chance', name: 'Plot Twist' },
  P('Luffy', 'navy', 350, [35, 175, 500, 1100, 1300, 1500]),
  { type: 'tax', name: 'Luxury Tax', amount: 100 },
  P('Zoro', 'navy', 400, [50, 200, 600, 1400, 1700, 2000]),
];

export const BUYABLE = BOARD.map((s, i) => (s.price ? i : -1)).filter(i => i >= 0);
export const GROUP_SQUARES = {};
BOARD.forEach((s, i) => { if (s.group) (GROUP_SQUARES[s.group] ||= []).push(i); });

// Card kinds: adv(to), near(rail|util), back(n), jail, gain(n), pay(n), free, repairs(h,ht), payEach(n), getEach(n)
export const CHANCE = [
  { text: 'A training arc pays off. Advance to GO.', k: 'adv', to: 0 },
  { text: 'Summoned to the Hashira meeting. Advance to Rengoku.', k: 'adv', to: 19 },
  { text: 'Domain expansion! Advance to Gojo.', k: 'adv', to: 29 },
  { text: 'Believe it! Advance to Naruto.', k: 'adv', to: 21 },
  { text: 'Set sail. Advance to the Going Merry.', k: 'adv', to: 5 },
  { text: 'Advance to the nearest ride. If owned, pay double rent.', k: 'near', kind: 'rail' },
  { text: 'Advance to the nearest ride. If owned, pay double rent.', k: 'near', kind: 'rail' },
  { text: 'Advance to the nearest power source. If owned, pay 10 times the dice.', k: 'near', kind: 'util' },
  { text: 'You found a hidden treasure. Collect $50.', k: 'gain', n: 50 },
  { text: 'Get Out of Jail Free. Keep this card until needed.', k: 'free' },
  { text: 'You took a wrong turn. Go back 3 spaces.', k: 'back', n: 3 },
  { text: 'Caught by the Survey Corps MPs. Go to Jail.', k: 'jail' },
  { text: 'Repair your bases: $25 per house, $100 per hotel.', k: 'repairs', h: 25, ht: 100 },
  { text: 'Ramen bill. Pay $15.', k: 'pay', n: 15 },
  { text: 'You were elected squad captain. Pay each player $50.', k: 'payEach', n: 50 },
  { text: 'Your manga got a sequel. Collect $150.', k: 'gain', n: 150 },
];

export const CHEST = [
  { text: 'Advance to GO. Collect your salary.', k: 'adv', to: 0 },
  { text: 'Bank error in your favour. Collect $200.', k: 'gain', n: 200 },
  { text: 'Senzu bean prescription. Pay $50.', k: 'pay', n: 50 },
  { text: 'You sold rare trading cards. Collect $50.', k: 'gain', n: 50 },
  { text: 'Get Out of Jail Free. Keep this card until needed.', k: 'free' },
  { text: 'Sent to detention. Go to Jail.', k: 'jail' },
  { text: 'Guild quest reward. Collect $100.', k: 'gain', n: 100 },
  { text: 'Tax refund. Collect $20.', k: 'gain', n: 20 },
  { text: 'It is your birthday. Collect $10 from every player.', k: 'getEach', n: 10 },
  { text: 'Life insurance matures. Collect $100.', k: 'gain', n: 100 },
  { text: 'Hospital fees after a boss fight. Pay $100.', k: 'pay', n: 100 },
  { text: 'Academy tuition. Pay $50.', k: 'pay', n: 50 },
  { text: 'Consulting fee for a rookie hero. Collect $25.', k: 'gain', n: 25 },
  { text: 'Street repairs: $40 per house, $115 per hotel.', k: 'repairs', h: 40, ht: 115 },
  { text: 'You won second prize in a cosplay contest. Collect $10.', k: 'gain', n: 10 },
  { text: 'You inherit an old dojo. Collect $100.', k: 'gain', n: 100 },
];

export const COLORS = {
  white:  { label: 'White',  fill: '#ffffff', ink: '#1b1d2a' },
  blue:   { label: 'Blue',   fill: '#2f6bff', ink: '#ffffff' },
  red:    { label: 'Red',    fill: '#e8323c', ink: '#ffffff' },
  yellow: { label: 'Yellow', fill: '#ffc81f', ink: '#1b1d2a' },
};

export const TOKENS = ['hat', 'plant', 'car', 'rocket', 'cat', 'guitar', 'boat', 'mug'];
export const TOKEN_LABEL = { hat: 'Hat', plant: 'Plant', car: 'Car', rocket: 'Rocket', cat: 'Cat', guitar: 'Guitar', boat: 'Sailboat', mug: 'Mug' };
