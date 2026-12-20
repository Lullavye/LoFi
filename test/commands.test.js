'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const commandsPath = path.resolve(__dirname, '../src/commands.js');
const ownerId = '1441178282883289302';

function run(source) {
  const result = spawnSync(process.execPath, ['-e', source], {
    encoding: 'utf8',
    env: { ...process.env, DISCORD_TOKEN: 'test-token', DB_PATH: ':memory:' },
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
}

test('owner-only commands are hidden from public help and visible to the configured owner', () => {
  run(`
    const assert = require('node:assert/strict');
    const commands = require(${JSON.stringify(commandsPath)});
    const ownerId = ${JSON.stringify(ownerId)};
    assert.equal(commands.commands.length, 253);
    assert.equal(commands.registry.size, 383);
    const registeredNames = new Set();
    for (const command of commands.commands) {
      for (const name of [command.name, ...command.aliases]) {
        assert.ok(!registeredNames.has(name), 'duplicate command or alias: ' + name);
        registeredNames.add(name);
      }
    }
    assert.equal(registeredNames.size, commands.registry.size);
    const publicCommands = commands.getVisibleCommands('regular-user');
    assert.ok(publicCommands.some((command) => command.name === 'balance'));
    assert.ok(publicCommands.every((command) => !command.ownerOnly && !command.hidden));
    assert.ok(!publicCommands.some((command) => ['hardreset', 'givecash', 'giveitem', 'eval', 'reload'].includes(command.name)));
    const ownerCommands = commands.getVisibleCommands(ownerId);
    for (const name of ['hardreset', 'givecash', 'giveitem', 'eval', 'reload']) {
      assert.ok(ownerCommands.some((command) => command.name === name && command.ownerOnly));
    }
    for (const name of ['bdsm', 'yiff', 'banktier', 'addsave']) {
      assert.equal(commands.registry.get(name).hidden, true);
      assert.equal(commands.registry.get(name).ownerOnly, true);
      assert.ok(!publicCommands.includes(commands.registry.get(name)));
      assert.ok(ownerCommands.includes(commands.registry.get(name)));
    }
    for (const name of [
      'weekly', 'work', 'beg', 'crime', 'rob', 'deposit', 'withdraw', 'leaderboard',
      'shop', 'buy', 'sell', 'inventory', 'use', 'iteminfo', 'gift', 'shopadd', 'shopremove',
      'stocks', 'stockbuy', 'stocksell', 'portfolio', 'pet', 'adopt', 'feed', 'play', 'rest',
      'petrename', 'petbio', 'petequip', 'petunequip', 'petlb', 'petstats', 'petshop', 'bounties', 'claimbounty', 'cancelbounty',
      'counting', 'slots', 'dice', '8ball', 'rps', 'trivia', 'guess', 'ticketsetup',
      'adduser', 'timeout', 'unmute', 'warn', 'warnings', 'clearwarns', 'ping', 'stats',
      'serverinfo', 'userinfo', 'avatar', 'profile', 'rank',
      'owo', 'airdrop', 'app', 'event', 'achievements', 'bj', 'hunt', 'cbounty',
      'friend', 'marry', 'titles', 'bal', 'remove', 'subscribe', 'cashout',
      'farm', 'petrace', 'setbio', 'setcounting', 'jail', 'setprefix', 'recode',
    ]) assert.ok(commands.registry.has(name), 'missing command: ' + name);
    for (const alias of ['bal', 'dep', 'with', 'lb', 'inv', 'bag', 'pets', 'petprofile', 'mypet', 'petinfo', 'cf', 'roll', 'mute', 'botinfo', 'whois', 'pf', 'purge', '8b', 'charging', 'worldevents', 'cowoncy', 'petstatus', 'serprefix', 'factoryresetusers']) {
      assert.ok(commands.registry.has(alias), 'missing alias: ' + alias);
    }
    const help = commands.registry.get('help');
    let publicHelp;
    let ownerHelp;
    const reply = (payload) => ({ embeds: payload.embeds });
    help.run({ message: { author: { id: 'regular-user' }, reply: (payload) => { publicHelp = reply(payload); } }, args: [], prefix: '!', isOwner: false });
    help.run({ message: { author: { id: ownerId }, reply: (payload) => { ownerHelp = reply(payload); } }, args: [], prefix: '!', isOwner: true });
    const publicText = publicHelp.embeds[0].toJSON().description;
    const ownerText = ownerHelp.embeds[0].toJSON().description;
    assert.doesNotMatch(publicText, /hardreset|givecash|giveitem|\\beval\\b|\\breload\\b|bdsm|yiff|banktier|Owner Atlas/);
    assert.match(ownerText, /hardreset/);
    assert.match(ownerText, /givecash/);
    assert.match(ownerText, /Owner Atlas/);
    assert.match(ownerText, /bdsm/);
    let restrictedHelp;
    help.run({
      message: { author: { id: 'regular-user' }, reply: (payload) => { restrictedHelp = payload; } },
      args: ['owner'], prefix: '!', isOwner: false,
    });
    assert.doesNotMatch(restrictedHelp.embeds[0].toJSON().description, /hardreset|givecash|giveitem|eval|reload/i);
    let restrictedHidden;
    help.run({
      message: { author: { id: 'regular-user' }, reply: (payload) => { restrictedHidden = payload; } },
      args: ['bdsm'], prefix: '!', isOwner: false,
    });
    assert.match(restrictedHidden.embeds[0].toJSON().description, /not available/i);
  `);
});

test('public commands run for non-owners while owner commands are silently ignored', () => {
  run(`
    const assert = require('node:assert/strict');
    const commands = require(${JSON.stringify(commandsPath)});
    let publicReplies = 0;
    let ownerReplies = 0;
    let multiPrefixReplies = 0;
    const makeMessage = (content, authorId, onReply) => ({
      guild: {}, guildId: 'guild', content, author: { id: authorId, bot: false },
      reply: async (payload) => { onReply(payload); },
    });
    (async () => {
      await commands.dispatchMessage(makeMessage('!balance', 'regular-user', () => { publicReplies += 1; }));
      await commands.dispatchMessage(makeMessage('!givecash 12345678901234567 10', 'regular-user', () => { ownerReplies += 1; }));
      await commands.dispatchMessage(makeMessage(',friend', 'regular-user', () => { multiPrefixReplies += 1; }));
      await commands.dispatchMessage(makeMessage("'jail", 'regular-user', () => { multiPrefixReplies += 1; }));
      assert.equal(publicReplies, 1);
      assert.equal(ownerReplies, 0);
      assert.equal(multiPrefixReplies, 2);
      assert.equal(commands.isCommandAvailable(commands.registry.get('balance'), 'regular-user'), true);
      assert.equal(commands.isCommandAvailable(commands.registry.get('givecash'), 'regular-user'), false);
      assert.equal(commands.isCommandAvailable(commands.registry.get('bdsm'), 'regular-user'), false);
    })().catch((error) => { console.error(error); process.exitCode = 1; });
  `);
});
