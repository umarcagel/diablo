/**
 * Wake-up content for the talking alarm: longer messages in five personalities, plus poems,
 * little songs, quotes, breathing guides, mini stories, riddles, gratitude prompts and proverbs.
 *
 * Copyright: everything here is either written for Diablo AI, or traditional / public-domain
 * (old folk songs and rhymes, and verse or prose from authors who died long ago). No modern song
 * lyrics are used. Spoken by the phone's voice, so "songs" are verses read in rhythm.
 */
import { personaFor, pickLine, stageFor, type Persona } from "./alarms";
import { isWakeUp } from "./daypart";
import { MORE_LONG_LINES } from "./alarm-content-long";
import { MORE_POEMS, MORE_QUOTES, MORE_SONGS } from "./alarm-content-more-a";
import { MORE_GRATITUDE, MORE_MINDFUL, MORE_PROVERBS, MORE_RIDDLES, MORE_STORIES } from "./alarm-content-more-b";

export type Flavor = "long" | "poems" | "songs" | "quotes" | "mindful" | "stories" | "riddles" | "gratitude" | "proverbs";

export const FLAVORS: ReadonlyArray<{ id: Flavor; label: string; hint: string }> = [
  { id: "long", label: "Longer wake-up messages", hint: "Warm, multi-sentence messages in five personalities." },
  { id: "poems", label: "Poems", hint: "Classic poems about mornings and rising, and a few written for you." },
  { id: "songs", label: "Little songs", hint: "Short original verses and old folk songs, read in rhythm." },
  { id: "quotes", label: "Quotes", hint: "Words from writers and thinkers to start the day." },
  { id: "mindful", label: "Calm breathing", hint: "A slow breathing and stretching guide." },
  { id: "stories", label: "Mini stories", hint: "A tiny story with a wake-up twist." },
  { id: "riddles", label: "Riddles and jokes", hint: "A gentle puzzle to wake your brain." },
  { id: "gratitude", label: "Gratitude", hint: "A moment to think of something good." },
  { id: "proverbs", label: "Proverbs", hint: "Old sayings about mornings and effort." },
];

export const DEFAULT_FLAVORS: Flavor[] = FLAVORS.map((f) => f.id);

// ---------------------------------------------------------------------------
// Longer persona messages ({time} is filled in). Index 0..2 = stage of ringing.

const BASE_LONG_LINES: Record<Persona, [string[], string[], string[]]> = {
  gentle: [
    [
      "Good morning. It's {time}. Before you do anything else, take one slow breath in, and let it go. Notice that you are warm, you are safe, and a new day is quietly waiting for you. Whenever you're ready, we'll begin together.",
      "Hello, sleepy one. It's {time}. The night did its job, and now it's handing the day over to you. There is no rush at all. Let your eyes open slowly, and let your first thought be a kind one.",
      "Gently now, it's {time}. The light is coming in, the world is stretching, and so can you. Wiggle your fingers, wiggle your toes, and remember that you chose this alarm because something good is ahead.",
      "A soft good morning to you. It's {time}. I hope you slept well. Today you don't have to be perfect, you only have to begin. Let's start with one small thing: take a deep breath and open your eyes.",
      "Rise softly, friend. It's {time}. The birds have been practising for you, the air is fresh, and the day has made room for you. Stretch your arms up high, and let your body wake at its own gentle pace.",
    ],
    [
      "I'm still here, and it's a little past {time}. I know the bed feels wonderful. When you're ready, roll your shoulders, sit up slowly, and let your feet find the floor. You can do it, one small step at a time.",
      "Still with me? It's after {time}. Dreams are lovely, but the morning has things for you too. Let's try just sitting up. Nothing else yet. Only sitting up.",
      "Good morning again. The day is still patient, but it would love to meet you. Take a drink of water if you can, and let the light reach your face. You are doing well.",
      "A kind reminder: you asked me to wake you, and I'm doing it with love. It's past {time}. A slow stretch, a deep breath, and you'll be surprised how good it feels to be up.",
    ],
    [
      "Dear friend, I'll keep asking nicely, because I care how your day goes. It's well past {time}. Sit up now, put your feet on the floor, and say out loud, I'm up. I'll be right here with you.",
      "I believe in you, and I won't stop until you're awake. The morning is warm, the day is ready, and you are stronger than the pillow. Up you come, gently but surely.",
      "Time to rise, truly. I've been soft and patient, and now I'm hopeful and firm. Take that breath, plant those feet, and begin. Your future self will thank you.",
    ],
  ],
  butler: [
    [
      "Good morning. It is {time}. I trust you slept well. Your day awaits at your convenience, though I would respectfully suggest that convenience arrives about now. Shall we begin with a stretch and a glass of water?",
      "Pardon the interruption. It is {time}, precisely as you requested. The household is quiet, the day is freshly pressed, and all that remains is for you to rise. I shall wait, discreetly, for as long as it takes. Which, I hope, is not long.",
      "Good day to you. The time is {time}. I have taken the liberty of waking you, and I have also taken the liberty of believing in you. A fine combination. Whenever you are ready, sir or madam.",
      "If I may, it is {time}. The sun has been up on your behalf, and it would be a shame to waste its efforts. A gentle stretch, a deep breath, and the day is entirely yours to command.",
      "Ahem. It is {time}. Your morning has been prepared with the greatest care, and it would be most improper to keep it waiting. Shall we say, within the next few minutes?",
    ],
    [
      "Forgive my persistence. It is past {time}, and I regret to report that the day is not getting any younger. If you would be so kind as to sit up, I shall consider my duties half complete.",
      "I do apologise for the repetition, but you are still horizontal, and it is well past {time}. A modest suggestion: feet to the floor, shoulders back, and a good morning to the world.",
      "A small reminder, delivered with the utmost respect. The morning is moving along, and so, I hope, are you. Perhaps a sip of water would help matters.",
      "I find, after long observation, that the first step is always the hardest. Might I suggest taking it now? I will hold the day open for you.",
    ],
    [
      "With the greatest respect, and a firm degree of affection, I must insist. It is well past {time}. Rise, if you would be so kind. The day has waited with remarkable grace, and so have I.",
      "I fear I must be direct. The hour is late, the day is ready, and so are you, whether you know it or not. Up, please. I shall bring the day to you.",
      "I will continue to speak, politely and indefinitely, until you are upright. Consider this a gentle ultimatum, delivered on a silver tray.",
    ],
  ],
  coach: [
    [
      "Good morning, champion. It's {time}. Today is a fresh scoreboard, and you haven't lost a single point yet. First move: feet on the floor, one big breath in, and let's get this day started the right way.",
      "Rise and shine. It's {time}. Every great day begins with one small win, and today's win is getting up. You can do this. On my count: three, two, one, and move.",
      "It's {time}, and the day is ready for its best player. That's you. Stretch those arms up high, take a deep breath, and tell yourself one good thing about today. Then stand tall.",
      "Good morning. The best athletes don't wait for motivation, they start moving and motivation catches up. It's {time}. Let's start with ten seconds. Sit up, shoulders back, breathe.",
      "Wake up, team of one. It's {time}. Yesterday is finished, tomorrow is not here, and today is yours to shape. Warm up first: roll your neck, shake your hands, and rise.",
    ],
    [
      "Come on, you set this alarm for a reason, and I know that reason matters to you. It's past {time}. We don't need a perfect start, we need a started start. Sit up now, and I'll count you in. Three, two, one.",
      "Still in bed? That's okay, champions rest, and now champions rise. Roll to the side, push up with your hands, and feel how good that first movement is.",
      "Halftime is over. It's after {time}, and the next play is yours. One small action: put both feet on the floor. That's it. That's the whole play.",
      "I see you, and I believe in you. The hardest rep is the first one, and you've already done the work of setting this alarm. Now let's finish the job and stand up.",
    ],
    [
      "Listen, I'm not going anywhere. It's well past {time}, and I know you have it in you. Stand up, stretch tall, and say it out loud: I'm up, and I'm ready. Then go get your day.",
      "Final push, champion. Take a deep breath, count to three, and rise. The version of you that stands up now is the version who wins later.",
      "No more waiting for the perfect moment. This is it. Up on three. One, two, three, and go. I'll be cheering the whole way.",
    ],
  ],
  sarcastic: [
    [
      "Oh good, you're alive. It's {time}. I'd say the day is young, but we both know it's already had a few hours without you. Tragic, really. Whenever you've finished with the pillow, the world would like a word.",
      "Good morning. Or whatever this is. It's {time}. I've been up for ages, mostly because I don't sleep, and I can confirm that nothing exciting has happened without you. Still, it would be nice if you joined.",
      "It's {time}. Your bed called. It said it's very flattered, but it's time to see other people. Like the ones who are awake.",
      "Rise and shine, I suppose. It's {time}. I'm told humans find this part difficult. I have no sympathy, but I do have a pleasant voice, so you're welcome.",
      "Breaking news: the sun is up, the birds are loud, and you are still in bed. Experts say the best treatment is standing. It's {time}. Try it.",
    ],
    [
      "Still asleep? Bold strategy. It's past {time}. I'll just keep talking in my soothing voice, which, scientifically, makes things worse for you. Up whenever you're ready, no pressure, only a little pressure.",
      "I'm not saying you're late, but the day has started to ask about you. It's after {time}. Maybe sit up, if only to prove me wrong.",
      "Another gentle reminder from your favourite assistant. The blanket is not going to file your taxes, and the pillow is not going to answer your messages. Up.",
      "I'll wait. Actually, no, I won't. It's past {time}. Let's agree you've had a lovely rest, and now it's time for a lovely rise.",
    ],
    [
      "Fine. I'll keep talking, calmly, forever, until you get up. I have all the time in the world, and so, according to your clock, do not you. It's well past {time}.",
      "At this point the alarm and I are having a better morning than you are. Join us. We have snacks. Okay, we don't, but you could get some.",
      "I admire your commitment to the bed. Truly. But I'm politely, persistently, and pleasantly asking you to leave it. Now, please.",
    ],
  ],
  dramatic: [
    [
      "Hear me, mortal. The hour of {time} is upon us, and destiny is waiting at your door with a steaming cup of opportunity. The sun has risen. The birds have sung. All that is missing is you, hero of this story.",
      "Awaken. {time} has come, and the world holds its breath. Mountains have waited ages for this moment, and rivers have run all night to carry you into it. Rise, and let the day begin.",
      "Behold, a new morning, unspoiled and shining, and entirely yours. It is {time}. Kings and queens have risen for less. Throw back the covers, and step into your legend.",
      "The curtain rises on a brand new day. It is {time}, and the stage is set, the lights are warm, and the audience, which is you, is eager. Take your place, star.",
      "From the depths of sleep, a voice calls out. It is I, your humble alarm, announcing the hour of {time}. Today holds adventure, and adventure does not wait for the late.",
    ],
    [
      "Lo, the hour grows late, and still you slumber. It is past {time}. The prophecy said you would rise. It did not say precisely when, but the prophecy is growing impatient.",
      "The heroes in the old stories never lingered this long under a blanket. Well, perhaps one did. But he is not in any story I know. Rise, brave one.",
      "I have rehearsed this speech all night. The day is vast, the morning is golden, and your destiny is somewhere out there, needing you upright.",
      "Time marches on, with drums and banners, and you are the missing marcher. Sit up, and join the parade.",
    ],
    [
      "Your empire quietly crumbles while you sleep. Please, great one, return to your throne, which is, in this case, the floor. It is well past {time}. The kingdom needs you standing.",
      "I have summoned thunder for lesser tasks. Today I summon only my gentlest, most dramatic voice. Rise. The world is better with you in it.",
      "This is the final chapter of the night, and the first line of the day. Make it a good one. Stand up, and say, I am here.",
    ],
  ],
};

// ---------------------------------------------------------------------------
// Poems. Public-domain classics (author named) and a few written for Diablo AI.

const BASE_POEMS: string[] = [
  "Here is a little poem to start your day. From Robert Browning, Pippa Passes. The year's at the spring, and day's at the morn. Morning's at seven. The hill-side's dew-pearled. The lark's on the wing. The snail's on the thorn. God's in his heaven. All's right with the world.",
  "A morning song from Shakespeare. Hark, hark, the lark at heaven's gate sings, and Phoebus begins to rise. His horses drink at the springs, on the flowers that hold the dew. And the marigolds begin to open their golden eyes. With everything that's pretty, my lady sweet, arise. Arise, arise.",
  "A few lines from Emily Dickinson. Will there really be a morning? Is there such a thing as day? Could I see it from the mountains, if I were as tall as they? There is, and you can see it, simply by getting up.",
  "From William Blake, Auguries of Innocence. To see a world in a grain of sand, and a heaven in a wild flower. Hold infinity in the palm of your hand, and eternity in an hour. Your first hour of today is waiting.",
  "From William Henley. It matters not how strait the gate, how charged with punishments the scroll. I am the master of my fate. I am the captain of my soul. Take the wheel, captain. The morning is yours.",
  "From Alfred Lord Tennyson, Ulysses. Though much is taken, much abides. And though we are not now that strength which in old days moved earth and heaven, that which we are, we are. One equal temper of heroic hearts. To strive, to seek, to find, and not to yield.",
  "From William Wordsworth. My heart leaps up when I behold a rainbow in the sky. So was it when my life began. So is it now I am a man. So be it when I shall grow old, or let me die. Let your heart leap a little this morning.",
  "From Rudyard Kipling, If. If you can fill the unforgiving minute with sixty seconds' worth of distance run, yours is the earth and everything that's in it. Here is your first minute of the day. Fill it gently.",
  "From Christina Rossetti. Who has seen the wind? Neither I nor you. But when the leaves hang trembling, the wind is passing through. Who has seen the wind? Neither you nor I. But when the trees bow down their heads, the wind is passing by. A good morning to the wind, and to you.",
  "From Henry Wadsworth Longfellow, A Psalm of Life. Let us then be up and doing, with a heart for any fate. Still achieving, still pursuing, learn to labour and to wait. Up and doing, friend. Gently.",
  "From Walt Whitman. That you are here, that life exists and identity, that the powerful play goes on, and you may contribute a verse. What will your verse be today?",
  "From William Shakespeare, Sonnet twenty nine. Like to the lark at break of day arising from sullen earth, sings hymns at heaven's gate. Rise like the lark this morning, and see how the whole day sings.",
  "A poem written for you. The sky has turned from grey to gold, the street is slowly waking. The kettle hums, the day unfolds, and so begins your making. Come, stretch your hands, take one deep breath, and meet the day halfway. The night is done with all its rest, and light has come to stay.",
  "A poem written for you. Somewhere a window catches fire with colours soft and low. The sun is climbing, step by step, so you can climb as slow. No need to run, no need to race, the morning is a friend. It only asks you stand up tall, and that is where we begin.",
  "A poem written for you. The pillow whispers, stay a while. The blanket hums a tune. But somewhere out beyond the door is a day that's waiting soon. So lift your head, and lift your eyes, and let your feet touch ground. A brand new day is standing there, with every gift it found.",
  "A poem written for you. Open the curtains, open your heart, open the day like a book. Each page is empty and kind and wide, so give it a loving look. The ink is yours, the pen is yours, the story is yours to write. Good morning, author, take your seat. The page is clean and bright.",
];

// ---------------------------------------------------------------------------
// Little songs: original verses and old traditional ones. Read slowly, with rhythm.

const BASE_SONGS: string[] = [
  "Here is a little wake-up song, written for you. Slow sun, slow sun, climbing up the hill. The world is soft, the air is still. Open one eye, then open two. The morning has a gift for you. Slow sun, slow sun, shining on the floor. Come on, come on, there's so much more.",
  "A morning song. Wake up, wake up, the day is new. The sky is putting on its blue. The clock is ticking, tick, tick, tock. The sunshine's knocking, knock, knock, knock. Wake up, wake up, it's time to rise. Stretch your arms up to the skies.",
  "An old song, passed down through the years. Are you sleeping? Are you sleeping? Brother John, Brother John? Morning bells are ringing. Morning bells are ringing. Ding, ding, dong. Ding, ding, dong. Ding, ding, dong. Time to wake up now.",
  "An old song, to be sung slowly. Row, row, row your boat, gently down the stream. Merrily, merrily, merrily, merrily, life is but a dream. And now the dream is over, and the morning has begun. So row your boat to shore, my friend, and meet the rising sun.",
  "A little song for you. Good morning, good morning, the day says hello. The sun's in the window, the breeze is on the go. Good morning, good morning, the flowers say hi. Put on your slippers and wave at the sky.",
  "A song for sleepy heads. One little stretch, and two little yawns, three little breaths for the new day dawns. Four little wiggles from head to toe. Five little steps, and away we go.",
  "A song of the morning. Rise up, rise up, like the sun on the sea. A little more light for you and for me. Rise up, rise up, like the wings of a bird. The softest of mornings is waiting, unheard. Rise up, rise up.",
  "A quiet song. The stars have gone to bed, my friend, the moon has said goodnight. The sun is yawning in the east and filling the world with light. So lift your head and lift your heart, and let the day begin. There's so much good outside this door, and so much more within.",
];

// ---------------------------------------------------------------------------

const BASE_QUOTES: string[] = [
  "A thought from Ralph Waldo Emerson. Write it on your heart that every day is the best day in the year. Today is the day. Let's begin.",
  "A thought from Henry David Thoreau. Morning is when I am awake and there is a dawn in me. Let the dawn in you wake up now.",
  "A thought from Benjamin Franklin. Early to bed and early to rise makes a man healthy, wealthy, and wise. Well, we can at least manage the second half.",
  "A thought from Marcus Aurelius. At dawn, when you have trouble getting out of bed, tell yourself: I am rising to do the work of a human being. Rise, and do your gentle share of it.",
  "A thought from Lao Tzu. A journey of a thousand miles begins with a single step. Today's single step is sitting up.",
  "A thought from Confucius. It does not matter how slowly you go, as long as you do not stop. Slowly is perfectly fine this morning.",
  "A thought from Helen Keller's era of great teachers. Keep your face to the sunshine and you cannot see a shadow. Turn toward the light in your window.",
  "A thought from Seneca. Putting off an action is the biggest waste of life. It robs us of each day. So let us take this day, gently, and start.",
  "A thought from Aristotle. We are what we repeatedly do. Excellence is not an act, but a habit. Let waking up kindly be today's habit.",
  "A thought from Mark Twain. The secret of getting ahead is getting started. You have already started by hearing this. Keep going.",
];

const BASE_MINDFUL: string[] = [
  "Let's wake up slowly together. Breathe in through your nose for four counts. One, two, three, four. Hold gently for four. One, two, three, four. Now breathe out slowly for six. One, two, three, four, five, six. Wonderful. Once more, and this time, wiggle your fingers and toes as you breathe.",
  "A gentle stretch to begin. Reach both arms above your head, and take a deep breath in. Stretch tall, like a tree reaching for the light. Now breathe out, and let your arms fall softly. Roll your shoulders back, twice. Roll your neck slowly to the left, and to the right. Your body is waking up.",
  "Here is a small morning scan. Notice your feet. Notice your legs. Notice your belly rising and falling. Notice your hands, and your shoulders. Notice that you are here, awake, and ready. Take one deep breath, and sit up when you're ready.",
  "A three breath morning. First breath, in through the nose, and out through the mouth. Say to yourself: I am awake. Second breath, slow and deep. Say: I am calm. Third breath, and sit up as you breathe in. Say: I am ready for today.",
  "Let's do a tiny wake up routine. Open your eyes wide, then close them softly. Open again. Smile, even a small one. It tells your brain that the day is good. Stretch your jaw. Take a deep breath, and say good morning to yourself, out loud.",
];

const BASE_STORIES: string[] = [
  "A very short story. A small bird sat on the edge of the nest, afraid to fly. Every morning she looked down and thought, tomorrow. But one morning the sun was so warm on her wings that she forgot to be afraid, and she simply stepped forward. And the air held her. That was the whole secret. The morning always holds you, once you step.",
  "A very short story. There was once a lighthouse keeper who was never tired, because every morning he said the same thing to the sea. Good morning, old friend, what shall we do today? And the sea, who could not answer, always seemed to smile. Good morning, friend. What shall we do today?",
  "A very short story. A little cloud woke up late, and felt silly, and tried to hide behind the mountain. But the sun said, you're right on time. Everyone arrives in their own good time, and the sky has room for you. So the cloud floated out, and made a lovely shadow on the hill. You too are on time.",
  "A very short story. In a small town, the baker woke before the sun, and every day he said, I'll make something warm for someone today. By the time the town woke up, the whole street smelled like kindness. What warm thing will you make today?",
  "A very short story. A traveller once asked an old tree, how do you stand so tall each morning? The tree said, I don't. I simply lean toward the light, and the rest takes care of itself. So today, lean toward the light, and let the rest follow.",
  "A very short story. The moon met the sun at the edge of the sky, and said, your turn. The sun smiled, and said, thank you for keeping watch. And so the night passed the day to the morning, and the morning passes it to you. Take the day. It's yours now.",
];

const BASE_RIDDLES: string[] = [
  "Here is a gentle riddle to wake your brain. What has hands but cannot clap? Think about it for a moment. The answer is, a clock. Which, as you can see, is the reason you're awake.",
  "A morning riddle. What gets bigger the more you take away from it? Take a moment. The answer is, a hole. Now let's fill your day with something better.",
  "A riddle for sleepy minds. What goes up but never comes down? Think about it. The answer is, your age. And yours is going up, one wonderful day at a time.",
  "Here's a riddle. I rise each day, but have no legs, and I set each night, but have no bed. What am I? The answer is, the sun. And it's up, so you should be too.",
  "A gentle joke to start the day. Why did the sun go to school? To get a little brighter. Now it's your turn. Brighten the day, one slow stretch at a time.",
  "A morning riddle. The more of me there is, the less you see. What am I? Think it over. The answer is, darkness. And as you can see, it's lifting.",
  "Here is a riddle for you. What can you catch, but never throw? The answer is, a cold. Which is why you should have a warm drink this morning.",
  "A riddle. Forward I am heavy, but backward I am not. What am I? The answer is, the word ton. Which is the weight your blanket is carrying right now. Let it go.",
];

const BASE_GRATITUDE: string[] = [
  "A small gratitude moment. Before you get up, think of one thing you're thankful for. It can be tiny. A warm blanket, a good friend, a cup of something hot. Hold that thought, and smile a little. That is a great way to begin.",
  "Let's start with thanks. Think of one person who made your life easier recently. Send them a quiet thank you in your mind. Now think of one thing about yourself that you appreciate. Take a breath, and begin your day with that warmth.",
  "A gentle question for this morning. What is one thing you're looking forward to today, even if it's small? A meal, a message, a walk. Think of it now, and let it pull you softly out of bed.",
  "A moment of thanks. Your body carried you through yesterday, and rested all night to be ready today. Place a hand on your chest, say thank you, and feel your heartbeat. Now, rise gently.",
  "Here's a simple practice. Name three good things you can hear, see, or feel right now. The light, the quiet, the softness of the bed. Notice them. That is how a good day starts.",
];

const BASE_PROVERBS: string[] = [
  "An old saying. The early bird catches the worm. But the second mouse gets the cheese. So there's no need to panic, only to rise gently.",
  "A proverb to wake up to. A journey of a thousand miles begins beneath one's feet. Put yours on the floor.",
  "An old saying says, well begun is half done. You've already begun by waking up. Now stand, and the rest is easier.",
  "A proverb. Every morning brings new potential, but if you dream of the possibilities all day, nothing moves. So let's move, softly.",
  "An old saying. The sun does not shine for a few trees and flowers, but for the wide world's joy. Your morning isn't only for you either. Rise, and share your light.",
  "A proverb from many places. Today is the first day of the rest of your life. A fresh page. Pick up the pen.",
];

export const POEMS: string[] = [...BASE_POEMS, ...MORE_POEMS];
export const SONGS: string[] = [...BASE_SONGS, ...MORE_SONGS];
export const QUOTES: string[] = [...BASE_QUOTES, ...MORE_QUOTES];
export const MINDFUL: string[] = [...BASE_MINDFUL, ...MORE_MINDFUL];
export const STORIES: string[] = [...BASE_STORIES, ...MORE_STORIES];
export const RIDDLES: string[] = [...BASE_RIDDLES, ...MORE_RIDDLES];
export const GRATITUDE: string[] = [...BASE_GRATITUDE, ...MORE_GRATITUDE];
export const PROVERBS: string[] = [...BASE_PROVERBS, ...MORE_PROVERBS];

/** Every longer persona message: the original ones plus the larger library. */
export const LONG_LINES: Record<Persona, [string[], string[], string[]]> = Object.fromEntries(
  (Object.keys(BASE_LONG_LINES) as Persona[]).map((p) => [p, [0, 1, 2].map((i) => [...BASE_LONG_LINES[p][i], ...MORE_LONG_LINES[p][i]])]),
) as Record<Persona, [string[], string[], string[]]>;

// ---------------------------------------------------------------------------
// Assembling one alarm's bank of spoken items.

const INTROS: Partial<Record<Flavor, string[]>> = {};

type PoolItem = { flavor: Flavor; text: string };

const POOLS: Record<Exclude<Flavor, "long">, string[]> = {
  poems: POEMS,
  songs: SONGS,
  quotes: QUOTES,
  mindful: MINDFUL,
  stories: STORIES,
  riddles: RIDDLES,
  gratitude: GRATITUDE,
  proverbs: PROVERBS,
};
void INTROS;

export type BankOptions = {
  alarmId: string;
  time: string;
  label?: string;
  tasks?: string[];
  flavors?: Flavor[];
  size?: number;
  rand?: () => number;
  /** Hour (0-23) the alarm rings at. When it is not a wake-up alarm the lines are reminder lines. */
  hour?: number;
};

function shuffle<T>(arr: T[], rand: () => number): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** A persona message for ring number `i`: long when allowed, otherwise the short built-in one. */
export function personaLine(opts: BankOptions, i: number, useLong: boolean): string {
  const rand = opts.rand ?? Math.random;
  const persona = personaFor(opts.alarmId, i);
  if (!useLong) return pickLine(persona, i, { time: opts.time, label: opts.label, tasks: opts.tasks }, rand);
  const pool = LONG_LINES[persona][stageFor(i)];
  let line = pool[Math.floor(rand() * pool.length)].replace("{time}", opts.time);
  if (i === 0) {
    if (opts.label) line += ` Your reminder is: ${opts.label}.`;
    if (opts.tasks?.length) line += ` You have ${opts.tasks.length} open ${opts.tasks.length === 1 ? "task" : "tasks"}, starting with ${opts.tasks[0]}.`;
  }
  return line;
}

/**
 * The ordered list of spoken items for one alarm: a personality message, then a different piece of
 * content, and so on, getting a little firmer over time. Never repeats an item inside one bank.
 */
export function assembleBank(opts: BankOptions): string[] {
  const rand = opts.rand ?? Math.random;
  const size = opts.size ?? 10;
  if (opts.hour !== undefined && !isWakeUp({ hour: opts.hour, label: opts.label })) {
    const out: string[] = [];
    for (let i = 0; i < size; i++) {
      out.push(pickLine(personaFor(opts.alarmId, i), Math.min(i, 3), { time: opts.time, label: opts.label, hour: opts.hour, reminder: true }, rand));
    }
    return out;
  }
  const enabled = (opts.flavors ?? DEFAULT_FLAVORS).filter((f): f is Flavor => f in { ...POOLS, long: 1 });
  const useLong = enabled.includes("long");
  const flavorIds = enabled.filter((f): f is Exclude<Flavor, "long"> => f !== "long");

  // Round-robin through the chosen flavours so the mix stays varied.
  const order = shuffle(flavorIds, rand);
  const pieces: PoolItem[] = [];
  const used = new Map<Flavor, string[]>();
  for (let n = 0; n < size && order.length > 0; n++) {
    const flavor = order[n % order.length];
    const pool = POOLS[flavor];
    const left = (used.get(flavor) ? pool.filter((t) => !used.get(flavor)!.includes(t)) : pool);
    const text = (left.length ? left : pool)[Math.floor(rand() * (left.length ? left.length : pool.length))];
    used.set(flavor, [...(used.get(flavor) ?? []), text]);
    pieces.push({ flavor, text });
  }

  // Slots: 0 persona(stage0), 1 piece, 2 persona(stage1), 3 piece, 4 piece, 5 persona(stage2), 6 piece, 7 persona, 8 piece, 9 persona
  const personaSlots = new Set([0, 2, 5, 7, 9, 11, 13]);
  const bank: string[] = [];
  let p = 0;
  for (let i = 0; i < size; i++) {
    if (personaSlots.has(i) || pieces.length === 0) bank.push(personaLine(opts, bank.length, useLong));
    else bank.push(pieces[p++ % pieces.length].text);
  }
  return bank;
}
