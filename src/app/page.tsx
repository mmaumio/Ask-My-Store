import { DEMO_PUBLIC_KEY } from "@/lib/demo";
import { Playground } from "./playground";

export default function Home() {
  return <Playground demoKey={DEMO_PUBLIC_KEY} />;
}
