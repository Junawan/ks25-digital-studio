"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";

import {
  ArrowLeft,
  CheckCircle2,
  Download,
  LoaderCircle,
  Play,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Badge } from "@/shared/components/ui/badge";
import { useWorkspace } from "@/core/workspace/WorkspaceProvider";
import { useModules } from "@/modules/module/use-modules";
import { useAuth } from "@/core/providers/AuthProvider";

import {
  DashboardProduct,
} from "@/modules/dashboard/dashboard.data";

interface Props {

  product: DashboardProduct;

}

export default function ProductHero({

  product,

}: Props) {

  const router =
    useRouter();
  const { hasModule, loading: workspaceLoading, workspace } = useWorkspace();
  const { user, loading: authLoading } = useAuth();
  const { install } = useModules();
  const [installing, setInstalling] = useState(false);
  const installed = hasModule(product.moduleId);

  async function handleInstall() {
    if (installing) return;
    setInstalling(true);
    try {
      await install(product.moduleId);
      toast.success(`${product.name} berhasil dipasang.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : `Gagal memasang ${product.name}.`);
    } finally {
      setInstalling(false);
    }
  }

  return (

<section
className="
relative
overflow-hidden
rounded-3xl
border
bg-gradient-to-br
from-violet-700
via-violet-600
to-fuchsia-600
text-white
"
>

<div
className="
absolute
-right-32
-top-32
h-96
w-96
rounded-full
bg-white/10
blur-3xl
"
/>

<div
className="
relative

grid

gap-10

p-6

lg:grid-cols-2

lg:items-center

lg:p-10
"
>

{/* LEFT */}

<div>

<Button

size="icon"

variant="secondary"

className="rounded-full"

onClick={()=>
router.back()
}

>

<ArrowLeft className="h-5 w-5"/>

</Button>

<div
className="
mt-8

flex

items-center

gap-5
"
>

<Image

src={product.logo}

alt={product.name}

width={90}

height={90}

className="
rounded-3xl
shadow-2xl
"

/>

<div>

<Badge
className="
bg-white/20
text-white
"
>

v{product.version}

</Badge>

<h1
className="
mt-3

text-3xl

font-bold

lg:text-5xl
"
>

{product.name}

</h1>

</div>

</div>

<p
className="
mt-6

max-w-xl

text-lg

leading-8

text-white/90
"
>

{product.longDescription}

</p>

<div
className="
mt-6

flex

flex-wrap

items-center

gap-3
"
>

{installed && <Badge
className="
bg-emerald-600
text-white
"
>

<CheckCircle2
className="
mr-2
h-4
w-4
"
/>

Terinstal

</Badge>
}

</div>

{user ? <Button

size="lg"

className="
mt-8

h-12

rounded-xl

bg-white

px-8

text-violet-700

hover:bg-white/90
"

onClick={() => installed ? router.push(product.route) : void handleInstall()}
disabled={authLoading || installing || (!!user && (workspaceLoading || !workspace))}

>

{installing ? <LoaderCircle className="mr-2 h-5 w-5 animate-spin" /> : installed ? <Play className="mr-2 h-5 w-5" /> : <Download className="mr-2 h-5 w-5" />}

{installing ? "Memasang Modul..." : installed ? "Buka Aplikasi" : user && workspaceLoading ? "Menyiapkan Akun..." : "Install Modul"}

</Button> : <div className="mt-8 flex flex-wrap items-center gap-3">
  <Button asChild size="lg" className="h-12 rounded-xl bg-white px-8 text-violet-700 hover:bg-white/90"><Link href={`/register?next=${encodeURIComponent(`/dashboard/apps/${product.moduleId}`)}`}>Ayo Mulai</Link></Button>
  <Link className="text-sm font-semibold text-white underline underline-offset-4" href={`/login?next=${encodeURIComponent(`/dashboard/apps/${product.moduleId}`)}`}>Sudah punya akun? Masuk</Link>
</div>}
{user && !workspaceLoading && !workspace && <p role="status" className="mt-3 max-w-md text-sm text-white/90">Akun ini belum memiliki ruang kerja aktif. Lengkapi profil usaha atau minta admin akun menyiapkannya sebelum memasang modul.</p>}

<Link href={`/aplikasi/${product.moduleId}`} className="mt-4 inline-flex text-sm font-semibold text-white underline underline-offset-4">
  Baca informasi lengkap {product.name}
</Link>

</div>

{/* RIGHT */}

<div
className="
flex

justify-center
"
>

<Image

src={product.heroImage}

alt={product.name}

width={650}

height={900}

priority

className="
w-full

max-w-md

rounded-3xl

shadow-2xl
"

/>

</div>

</div>

</section>

  );

}
