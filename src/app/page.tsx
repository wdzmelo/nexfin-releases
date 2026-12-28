import { redirect } from "next/navigation";

// O proxy já envia visitantes sem sessão para /login; quem está logado cai no Dashboard.
export default function Home() {
  redirect("/dashboard");
}
