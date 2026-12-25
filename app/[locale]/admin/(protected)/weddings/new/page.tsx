import { CreateWeddingForm } from "@/components/admin/create-wedding-form";
import { requireOperatorPage } from "@/lib/operator-page";

export default async function NewWeddingPage({ params }: { params: Promise<{ locale: string }> }) {
    const { user } = await requireOperatorPage((await params).locale);

    return (
        <div className="max-w-2xl mx-auto py-10 px-4">
            <CreateWeddingForm adminEmail={user.email ?? ""} />
        </div>
    );
}
