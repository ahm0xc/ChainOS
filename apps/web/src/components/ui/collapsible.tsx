import { Collapsible as CollapsiblePrimitive } from "@base-ui/react/collapsible";

function Collapsible({ ...props }: CollapsiblePrimitive.Root.Props) {
  return <CollapsiblePrimitive.Root data-slot="collapsible" {...props} />;
}

function CollapsibleTrigger({ ...props }: CollapsiblePrimitive.Trigger.Props) {
  return (
    <CollapsiblePrimitive.Trigger data-slot="collapsible-trigger" data-cuelume-tap {...props} />
  );
}

function CollapsibleContent({
  className,
  children,
  ...props
}: Omit<CollapsiblePrimitive.Panel.Props, "className"> & { className?: string }) {
  return (
    <CollapsiblePrimitive.Panel
      data-slot="collapsible-content"
      className="ease-out-expo relative h-(--collapsible-panel-height) overflow-hidden transition-[height,opacity,filter] duration-250 data-ending-style:opacity-0 data-ending-style:duration-200 data-starting-style:opacity-0 motion-safe:data-ending-style:h-0 motion-safe:data-ending-style:blur-sm motion-safe:data-starting-style:h-0 motion-safe:data-starting-style:blur-sm motion-reduce:transition-opacity"
      {...props}
    >
      <div className={className}>{children}</div>
    </CollapsiblePrimitive.Panel>
  );
}

export { Collapsible, CollapsibleTrigger, CollapsibleContent };
