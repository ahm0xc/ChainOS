import { Container } from "../components/container.tsx";
import { plugins } from "../content.ts";

const leftPlugins = plugins.items.slice(0, 4);
const rightPlugins = plugins.items.slice(4);

function PluginCells({ items }: { items: typeof plugins.items }) {
  return (
    <ul className="bg-line grid grid-cols-2 gap-px">
      {items.map((item) => (
        <li
          key={item.name}
          className="bg-page hover:bg-canvas flex min-h-[128px] flex-col justify-center p-5 transition-colors duration-150"
        >
          <span className="flex items-center gap-2.5 text-[15px]/6 font-medium tracking-[-0.01em]">
            <img src={item.icon} width={20} height={20} alt="" loading="lazy" className="size-5" />
            {item.name}
          </span>
          <span className="text-muted mt-2 text-[13px]/5">{item.body}</span>
        </li>
      ))}
    </ul>
  );
}

export function PluginsSection() {
  return (
    <section id="plugins" aria-labelledby="plugins-title" className="pt-10 pb-16 sm:pb-24">
      <Container>
        <p className="text-muted text-center text-[12px]/4 font-medium tracking-[0.08em] uppercase">
          Plugins that ship with ChainOS
        </p>
        <div className="bg-line mt-6 grid gap-px overflow-hidden rounded-[14px] shadow-[0_0_0_0.5px_var(--color-line)] lg:grid-cols-[1fr_1.1fr_1fr]">
          <PluginCells items={leftPlugins} />
          <div className="bg-page flex flex-col justify-center p-7 max-lg:order-first sm:p-9">
            <h2 id="plugins-title" className="text-[19px]/7 font-medium tracking-[-0.015em]">
              {plugins.title}
            </h2>
            <p className="text-soft mt-3 text-[15px]/6">{plugins.lead}</p>
          </div>
          <PluginCells items={rightPlugins} />
        </div>
      </Container>
    </section>
  );
}
