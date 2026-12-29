import BOT from '../../../server/data/telegram-bot.json'
import { C, Callout, DocLink, DocPage, Ext, Fields, List, P, Section } from '../DocPage'
import { AlertChannelsPanel, StatusHistory } from '../ProductCharts'

const sections = [
  { id: 'what', title: 'What the bot does' },
  { id: 'live', title: 'Live status' },
  { id: 'channel', title: 'The News channel' },
  { id: 'commands', title: 'Commands' },
  { id: 'menus', title: 'Menus' },
  { id: 'apply', title: 'Join the team' },
  { id: 'connect', title: 'Connecting a chat' },
  { id: 'alerts', title: 'Alerts and Mute' },
  { id: 'mini-app', title: 'The Mini App' },
  { id: 'groups', title: 'Groups' },
  { id: 'privacy', title: 'Announcements and privacy' },
]

/** The command table is the bot's own list: server/data/telegram-bot.json sets both. */
const commands: [string, string, string][] = BOT.commands.map((c) => [`/${c.command}${'example' in c ? ` ${c.example}` : ''}`, 'group' in c ? 'private, groups' : 'private', c.docs])
const groupList = BOT.groupOrder.map((c) => `/${c}`)

export function TelegramDocs() {
  return (
    <DocPage
      slug="telegram"
      eyebrow="PRODUCTS · TELEGRAM"
      title="Telegram bot"
      description="The @GullyLabsBot Telegram bot and its Mini App: every Gully Labs product and what works now, joining the team in the chat, help, stock token gaps and alerts with Mute, connecting a chat from the app, the @GullyLabsNews channel requirement, groups and announcements."
      lead={
        <>
          <Ext href="https://t.me/GullyLabsBot">@GullyLabsBot</Ext> puts every Gully Labs product, what works now, your alerts, Zayden and the way into the team in Telegram, with a Mini App for the full screens.
        </>
      }
      sections={sections}
    >
      <Section id="what" title="What the bot does">
        <List>
          <li>Shows every Gully Labs product: what it does, whether it is working now, and its site, app, docs and Telegram links.</li>
          <li>Takes your application to join the team, step by step in the chat, and lets you write to us.</li>
          <li>Looks up any stock token the tracker follows, on Robinhood Chain, BNB Chain and Solana, with its gap to the fair price and a 24-hour sparkline.</li>
          <li>Lists the widest gaps now and the biggest gap moves over 24 hours and one hour.</li>
          <li>Delivers your gap and Holder Map alerts, and lets you pause, mute, test or delete them.</li>
          <li>Answers questions through <DocLink to="gully-ai">Zayden</DocLink>.</li>
        </List>
        <P>A figure the bot could not read is called unreadable, never shown as zero.</P>
      </Section>

      <Section id="live" title="Live status">
        <P>
          Which alert channels this server offers right now, and the server’s own check of the bot’s webhook over the last 24 hours (Telegram’s <C>getWebhookInfo</C>: updates waiting and the last delivery error). The full picture is on the{' '}
          <DocLink to="status">Status</DocLink> page.
        </P>
        <AlertChannelsPanel />
        <StatusHistory ids={['telegram']} title="TELEGRAM BOT WEBHOOK, LAST 24 H" />
      </Section>

      <Section id="channel" title="The News channel">
        <P>
          The menu, products, status, Join the team and help are open to everyone. The stock, alert and check screens, Zayden and the Mini App require following <Ext href="https://t.me/GullyLabsNews">@GullyLabsNews</Ext>, our news channel. Without it the bot shows a “Join @GullyLabsNews” button and an
          “I’ve joined” button that checks again.
        </P>
        <Callout label="ALERTS ARE NEVER GATED">
          Alert deliveries and their Mute buttons always work, followed or not: alerts are part of a service you may have paid for. So do the ways out: listing, pausing and deleting your own alerts, and stopping announcements.
        </Callout>
        <P>If Telegram cannot tell the bot whether you follow the channel, the bot lets you through rather than locking you out.</P>
      </Section>

      <Section id="commands" title="Commands">
        <P>The Menu button next to the text box lists these. Each one opens the matching screen.</P>
        <Fields
          head={['Command', 'Where', 'What it does']}
          rows={commands}
        />
        <P>
          <C>/start</C> always opens the main menu. The first time it comes with our banner; after that the new menu replaces the old one. <C>/menu</C> does the same.
        </P>
      </Section>

      <Section id="menus" title="Menus">
        <P>The bot is menu-driven: each screen is one message, edited in place as you tap. The main menu leads to:</P>
        <List>
          <li>
            <strong className="text-ink">Products</strong>: a button for every Gully Labs product, with its card: what it does, whether it is working now, its links.
          </li>
          <li>
            <strong className="text-ink">What works now</strong>: how many products answer, and which do not, checked now.
          </li>
          <li>
            <strong className="text-ink">Ask Zayden</strong>: type a question; the answer names its sources.
          </li>
          <li>
            <strong className="text-ink">Stock tokens</strong>: find a stock by chain and ticker, then its card with a 24-hour line and a step-by-step alert maker. Top gaps, Movers (24 h or 1 h) and My alerts are here too.
          </li>
          <li>
            <strong className="text-ink">Join the team</strong>: apply here, or link your account if you are on the team.
          </li>
          <li>
            <strong className="text-ink">More</strong>: Token holders (Zayden’s Holder Map), Contract checks, Write to us, Open app, Settings, and links to the dashboard, docs, blog and news.
          </li>
          <li>
            <strong className="text-ink">Settings</strong>: mute every alert for 24 hours, usage notices on or off, announcements on or off, unlink this chat.
          </li>
        </List>
        <P>
          Every card ends with <strong className="text-ink">Close</strong>, which takes the message away and changes nothing else.
        </P>
      </Section>

      <Section id="apply" title="Join the team">
        <P>
          Send <C>/apply</C> or tap Join the team. Four steps: sign in with Oriden, a few questions about you, your X account and wallet, then check and send. You can skip X and the wallet, stop at any time and come back later: your answers
          are saved.
        </P>
        <List>
          <li>Only signing in, connecting X and signing with your wallet open a page, in your phone’s own browser. Each link works once, for 15 minutes, and only for the Telegram account that asked for it.</li>
          <li>A person reads every application. The answer comes to the same chat, with the reason if it is no.</li>
          <li>The bot never asks for a seed phrase or a key.</li>
        </List>
        <P>
          Already on the team? Tap <strong className="text-ink">I am on the team</strong>, sign in once and confirm: the chat is linked and shows your tasks, proof and pay. The same application is on the web at{' '}
          <Ext href="https://team.gullylabs.xyz/apply">team.gullylabs.xyz/apply</Ext>.
        </P>
      </Section>

      <Section id="connect" title="Connecting a chat">
        <P>Alerts belong to a wallet account in the app. You connect a Telegram chat to it once, with no chat id to copy:</P>
        <List>
          <li>
            Open the app at <Ext href="https://app.gullylabs.xyz/#telegram">app.gullylabs.xyz</Ext>, go to Settings, then Telegram, and press <strong className="text-ink">Connect Telegram</strong>.
          </li>
          <li>The app makes a one-time code (valid for 10 minutes, usable once; only its hash is stored) and opens the bot with it. Press Start.</li>
          <li>The bot confirms the link. New alerts deliver to that chat by default.</li>
        </List>
        <P>
          One chat per account: a newer link replaces the older one. <C>/stop</C> or Settings → Unlink removes it. Alerts follow the same plan limits as in the app; see <DocLink to="plans-alerts">Plans &amp; alerts</DocLink>.
        </P>
      </Section>

      <Section id="alerts" title="Alerts and Mute">
        <P>
          Gap alerts and Holder Map alerts are created in the app, the bot or the Mini App, all through the same rules. Each delivery carries a <strong className="text-ink">Mute 24h</strong> button that silences that
          alert for a day; Settings can mute every alert at once.
        </P>
        <P>Sending respects Telegram’s own limits (about one message a second per chat), so a burst of alerts arrives spread out rather than dropped.</P>
      </Section>

      <Section id="mini-app" title="The Mini App">
        <P>
          The Mini App is the Gully app inside Telegram, at <Ext href="https://gullylabs.xyz/tg">gullylabs.xyz/tg</Ext>. Open it from the “Open app” button under More, from <C>/app</C>, or from the bot profile’s Open app button.
        </P>
        <List>
          <li>
            <strong className="text-ink">Gaps</strong>: every tracked token across chains with its 24-hour gap line.
          </li>
          <li>
            <strong className="text-ink">Stock</strong>: a 24-hour chart and an alert composer; Telegram’s main button creates the alert.
          </li>
          <li>
            <strong className="text-ink">Launches</strong>: launchpad launches per chain, each with its Holder Map.
          </li>
          <li>
            <strong className="text-ink">My alerts</strong>: your linked account’s alerts, to pause, resume, test or delete.
          </li>
          <li>
            <strong className="text-ink">Holders</strong>: a token’s Holder Map, opened from the bot’s “Holders” button.
          </li>
        </List>
        <P>
          It follows your Telegram theme. Every request is signed with the data Telegram gives the app, checked on our server and refused when older than 24 hours; nothing is stored as a session. The News channel requirement applies here too, with
          the same exits left open. More: <DocLink to="telegram-mini-app">Telegram Mini App</DocLink>.
        </P>
      </Section>

      <Section id="groups" title="Groups">
        <P>
          In a group the bot answers a command with one short line and one button that opens your private chat with it. Groups list {groupList.join(', ')}. The answer goes away by itself after about two minutes; the person who asked, or a group
          admin, can close it sooner. A group can receive alerts: link it with a code from the app the same way. Only the person who linked a group can unlink it, or mute alerts there. Zayden never reads a workspace from a group.
        </P>
      </Section>

      <Section id="privacy" title="Announcements and privacy">
        <P>The bot never asks for your keys. Alerts come only when you set them. We sometimes send news after you press Start.</P>
        <P>
          When you start the bot in a private chat we record when you first and last used it, your language, whether the chat is linked, whether you follow the News channel as last read, and whether you opted out of announcements. Occasional
          announcements go to private chats only; “Stop announcements” on any of them, or <C>/stop announcements</C>, turns them off. That never stops your alerts.
        </P>
        <P>
          Details are in the privacy policy at <Ext href="https://gullylabs.xyz/privacy">gullylabs.xyz/privacy</Ext>.
        </P>
      </Section>
    </DocPage>
  )
}
