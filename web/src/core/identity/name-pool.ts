/**
 * Funny player names: one word each, all lower case, and shown as written.
 * Bots are dealt names from here, and a first-time player finds one already
 * typed into the lobby's name field.
 *
 * Keep each name within `MAX_NAME_LENGTH` (16) so a dealt name is one the
 * player could have typed.
 */
export const NAME_POOL: readonly string[] = [
    "pickles", "nugget", "waffles", "biscuit", "potato", "goblin", "muffin", "toaster", "noodle", "pigeon",
    "banana", "sausage", "turnip", "pancake", "bubbles", "wombat", "meatball", "pickle", "crumpet", "dumpling",
    "sprout", "taco", "cheddar", "bean", "goose", "hamster", "donut", "nacho", "plonker", "bozo",
];
