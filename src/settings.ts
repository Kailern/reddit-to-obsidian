import { App, PluginSettingTab, Setting } from 'obsidian';
import type { TextComponent } from 'obsidian';
import type RedditSavesPlugin from './main';

interface SecretSettingOptions {
  name: string;
  description: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => Promise<void>;
}

function addSecretSetting(containerEl: HTMLElement, options: SecretSettingOptions): void {
  const setting = new Setting(containerEl).setName(options.name).setDesc(options.description);
  let text!: TextComponent;
  setting.addText((t) => {
    text = t;
    t.inputEl.type = 'password';
    t.setPlaceholder(options.placeholder).setValue(options.value).onChange(options.onChange);
  });
  setting.addExtraButton((button) => {
    button
      .setIcon('eye')
      .setTooltip('Afficher la valeur')
      .onClick(() => {
        const show = text.inputEl.type === 'password';
        text.inputEl.type = show ? 'text' : 'password';
        button.setIcon(show ? 'eye-off' : 'eye');
        button.setTooltip(show ? 'Masquer la valeur' : 'Afficher la valeur');
      });
  });
}

export class RedditSavesSettingTab extends PluginSettingTab {
  plugin: RedditSavesPlugin;

  constructor(app: App, plugin: RedditSavesPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.createEl('h2', { text: 'Reddit Saves Importer' });

    new Setting(containerEl)
      .setName("Nom d'utilisateur Reddit")
      .setDesc('Ton pseudo, sans le /u/ ni les URLs.')
      .addText((t) =>
        t
          .setPlaceholder('ex. mon_pseudo')
          .setValue(this.plugin.settings.username)
          .onChange(async (v) => {
            this.plugin.settings.username = v.trim();
            await this.plugin.saveSettings();
          }),
      );

    addSecretSetting(containerEl, {
      name: 'Valeur du cookie reddit_session',
      description:
        "Colle uniquement la valeur, sans écrire `reddit_session=`. Le bouton œil permet de la vérifier. Stockée EN CLAIR dans data.json : vault personnel uniquement.",
      placeholder: 'Valeur de reddit_session',
      value: this.plugin.settings.redditSession,
      onChange: async (value) => {
        this.plugin.settings.redditSession = value.trim();
        await this.plugin.saveSettings();
      },
    });

    new Setting(containerEl)
      .setName('Dossier parent')
      .setDesc('Les notes seront rangées dans <dossier parent>/<subreddit>/<titre> - <id>.md.')
      .addText((t) =>
        t
          .setPlaceholder('Reddit')
          .setValue(this.plugin.settings.parentFolder)
          .onChange(async (v) => {
            this.plugin.settings.parentFolder = v.trim();
            await this.plugin.saveSettings();
          }),
      );

    new Setting(containerEl)
      .setName('Inclure le texte et les médias des posts')
      .setDesc('Texte, images et GIF sont intégrés ; les médias Reddit sont téléchargés dans assets/<post-id>.')
      .addToggle((t) =>
        t.setValue(this.plugin.settings.includeSelftext).onChange(async (v) => {
          this.plugin.settings.includeSelftext = v;
          await this.plugin.saveSettings();
        }),
      );

    const statusEl = containerEl.createEl('p', {
      text: 'Le test vérifie le cookie, le compte authentifié, la correspondance du pseudo, la liste saved et les contenus détectés. Aucun post ne sera créé et aucun média ne sera téléchargé.',
    });
    statusEl.style.whiteSpace = 'pre-wrap';
    const run = async (pending: string, action: () => Promise<string>): Promise<void> => {
      statusEl.textContent = pending;
      const message = await action();
      statusEl.textContent = message;
    };

    new Setting(containerEl)
      .setName('Diagnostic et import')
      .addButton((button) =>
        button.setButtonText('Tester compte + saves').onClick(() => {
          void run('Test de connexion en cours…', () => this.plugin.testConnection());
        }),
      )
      .addButton((button) =>
        button
          .setButtonText("Lancer l'import")
          .setCta()
          .onClick(() => {
            void run('Import en cours…', () => this.plugin.importSaves());
          }),
      );

    const help = containerEl.createDiv();
    help.createEl('h3', { text: 'Obtenir la valeur de reddit_session' });
    help.createEl('ol', {}).innerHTML = [
      'Connecte-toi sur <b>old.reddit.com</b> dans ton navigateur.',
      'Ouvre les outils de développement (F12) → <b>Stockage</b> (Firefox) ou <b>Application</b> (Chrome) → <b>Cookies</b> → <b>old.reddit.com</b>.',
      'Dans la ligne <b>reddit_session</b>, copie uniquement la <b>valeur</b> du cookie.',
      'Colle cette valeur dans le champ ci-dessus et utilise le bouton œil pour la vérifier.',
      'Clique sur <b>Tester compte + saves</b> : le diagnostic doit confirmer ton pseudo et l’accès à la liste saved.',
    ].join('');
    help.createEl('p', {
      text: "Le plugin construit lui-même le header Cookie. Le diagnostic vérifie d'abord le compte avec /api/me.json, puis la liste avec saved.json, sans application OAuth. Les redirections vers un autre domaine ne sont pas suivies et le cookie n'y est jamais envoyé. Les cookies token et token_v2 ne sont pas nécessaires pour cette lecture.",
    });
    help.createEl('p', {
      text: 'Limites connues : Reddit ne liste que les ~1000 derniers saves, le scraping peut casser si Reddit change son HTML. Usage personnel uniquement, à tes risques.',
    });
  }
}
