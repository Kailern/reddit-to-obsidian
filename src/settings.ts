import { App, PluginSettingTab, Setting } from 'obsidian';
import type RedditSavesPlugin from './main';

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

    new Setting(containerEl)
      .setName('Cookie de session Reddit')
      .setDesc(
        "Valeur complète de l'en-tête Cookie (ex. reddit_session=...; token=...). Stockée EN CLAIR dans data.json : vault personnel uniquement, ne partage pas ce vault.",
      )
      .addText((t) => {
        t.inputEl.type = 'password';
        t.setPlaceholder('reddit_session=...; token=...')
          .setValue(this.plugin.settings.cookie)
          .onChange(async (v) => {
            this.plugin.settings.cookie = v.trim();
            await this.plugin.saveSettings();
          });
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
      .setName('Utiliser old.reddit.com')
      .setDesc('Recommandé : le HTML y est beaucoup plus simple et stable à parser.')
      .addToggle((t) =>
        t.setValue(this.plugin.settings.useOldReddit).onChange(async (v) => {
          this.plugin.settings.useOldReddit = v;
          await this.plugin.saveSettings();
        }),
      );

    new Setting(containerEl)
      .setName('Inclure le texte des posts')
      .setDesc('Sinon, seule une note avec les métadonnées et les liens est créée.')
      .addToggle((t) =>
        t.setValue(this.plugin.settings.includeSelftext).onChange(async (v) => {
          this.plugin.settings.includeSelftext = v;
          await this.plugin.saveSettings();
        }),
      );

    new Setting(containerEl).setName('Importer maintenant').addButton((b) =>
      b
        .setButtonText("Lancer l'import")
        .setCta()
        .onClick(() => {
          void this.plugin.importSaves();
        }),
    );

    const help = containerEl.createDiv();
    help.createEl('h3', { text: 'Obtenir ton cookie de session' });
    help.createEl('ol', {}).innerHTML = [
      'Connecte-toi sur <b>old.reddit.com</b> dans ton navigateur.',
      'Ouvre les outils de développement (F12) → onglet <b>Stockage</b> (Firefox) ou <b>Application</b> (Chrome) → <b>Cookies</b> → <b>old.reddit.com</b>.',
      'Copie la <b>valeur</b> du cookie <b>reddit_session</b> (ainsi que <b>token</b> si présent).',
      "Colle-les dans le champ ci-dessus sous la forme <code>reddit_session=VALEUR; token=VALEUR</code>.",
      "Le cookie expire à la déconnexion : si l'import échoue avec une page de connexion, recopiez-en un nouveau.",
    ].join('');
    help.createEl('p', {
      text: 'Limites connues : Reddit ne liste que les ~1000 derniers saves, le scraping peut casser si Reddit change son HTML, et les requêtes automatisées peuvent être bloquées. Usage personnel uniquement, à tes risques.',
    });
  }
}
