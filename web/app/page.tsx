import Link from "next/link";
import Image from "next/image";
import { SiteHeader } from "@/components/landing/SiteHeader";

const WORKSPACE = "/home";

export default function LandingPage() {
  return (
    <div className="desk-page">
      <SiteHeader />

      <section className="desk-hero">
        <div className="desk-hero-copy desk-enter">
          <h1 className="desk-display">
            和你的猫猫，
            <span className="desk-display-accent">写下第一个故事</span>
          </h1>
          <p className="desk-lede">
            写下角色对白，给玩家一个选择。边写边玩，导出能在游戏里运行的 Ink 剧本。
          </p>
          <Link href="/game" className="desk-cta">
            试玩并写游戏剧本
          </Link>
          <p className="mt-3 text-sm text-stone-400">无需登录 · 仅在此浏览器保存</p>
        </div>

        <div className="desk-hero-asset desk-enter desk-enter-delay">
          <div className="desk-plate">
            <div className="desk-plate-cat">
              <Image
                src="/icon.png"
                alt="DRAMO 猫猫，正在写本子"
                fill
                sizes="(max-width: 768px) 80vw, 420px"
                className="object-contain"
                style={{ filter: "invert(1) brightness(0.92)" }}
                priority
              />
            </div>
            <aside className="desk-excerpt" aria-label="示例场次">
              <p className="desk-excerpt-loc">雾港。末班船即将离岸。</p>
              <p className="desk-excerpt-char">阿灯</p>
              <p className="desk-excerpt-line">邮差，最后帮我跑一趟吧。</p>
            </aside>
          </div>
        </div>
      </section>

      <section className="desk-section">
        <h2 className="desk-section-title">一个选择，两条归途</h2>
        <p className="desk-section-body">
          《雾港最后一班船》里，接不接这封信，会改变你在码头能做的事。
        </p>
        <div className="desk-sheet">
          <div className="desk-sheet-col">
            <p className="desk-sheet-kicker">接过信</p>
            <p className="desk-sheet-text">穿过海堤，遇到随机事件。你可以把信交给船长，拿到五枚铜币。</p>
          </div>
          <div className="desk-sheet-col desk-sheet-col-warm">
            <p className="desk-sheet-kicker">直接去码头</p>
            <p className="desk-sheet-text">付清两枚铜币，登船离开。</p>
            <p className="desk-sheet-text">雾港的灯，第一次在你身后亮起。</p>
          </div>
        </div>
      </section>

      <section className="desk-section desk-section-tight">
        <div className="desk-split">
          <article className="desk-tile desk-tile-lead">
            <h3>剧本</h3>
            <p>按场次写下动作和对白，导出后可以直接进组。</p>
          </article>
          <div className="desk-tile-stack">
            <article className="desk-tile">
              <h3>分镜</h3>
              <p>一场戏拆成镜头，画面和文字并排改。</p>
            </article>
            <article className="desk-tile">
              <h3>角色</h3>
              <p>档案、关系、外形，写的时候随时对照。</p>
            </article>
          </div>
        </div>
      </section>

      <section className="desk-close">
        <h2 className="desk-display desk-display-close">也可以写影视剧本。</h2>
        <Link href={WORKSPACE} className="desk-cta">
          开始写作
        </Link>
      </section>

      <footer className="desk-footer">
        <span className="desk-wordmark">DRAMO</span>
        <span>本地创作台</span>
      </footer>
    </div>
  );
}
