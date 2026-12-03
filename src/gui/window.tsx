import { Command, SettingsPage, Style, type Plugin } from "@opencode/plugin/gui"
import type { definition } from "./definition"
import { SettingsView } from "./SettingsView"
import css from "./styles.css?inline"

export const setup: Plugin.Setup<typeof definition> = (ctx) => {
  ctx.add(Style, css)

  ctx.add(SettingsPage, {
    id: "model-studio",
    icon: "models",
    get title() {
      return ctx.t("page.title")
    },
    get entries() {
      return [
        {
          id: "defaults",
          title: ctx.t("entry.defaults"),
          keywords: "model small_model default_agent 模型 默认",
        },
        {
          id: "providers",
          title: ctx.t("entry.providers"),
          keywords: "provider anyrouter mysub2api baseURL models 中转",
        },
        {
          id: "secrets",
          title: ctx.t("entry.secrets"),
          keywords: "secret apiKey key file 密钥",
        },
      ]
    },
    render: (input) => <SettingsView target={input.target} />,
  })

  ctx.add(
    Command,
    (): Command => ({
      id: "open",
      title: ctx.t("command.open"),
      description: ctx.t("command.description"),
      keywords: "model provider config jsonc secrets studio 模型 配置 中转",
      section: "model",
      slash: { name: "model-studio" },
      featured: true,
      run: () => {
        ctx.layout.settings("model-studio")
      },
    }),
  )
}
