import { Plus } from "lucide-react";
import CityList from "@/components/generation/CityList";
import { Button } from "@/components/ui/button";
import { useCanGenerate } from "@/hooks/use-role";

interface GenerateCitySidebarProps {
    setIsGenerateModalOpen: (isOpen: boolean) => void;
}

const GenerateCitySidebar = ({ setIsGenerateModalOpen }: GenerateCitySidebarProps) => {
    const canGenerate = useCanGenerate();

    return (
        <div className="w-72 bg-background border-r p-4 flex flex-col">
            {canGenerate && (
                <div className="mb-6">
                    <Button
                        onClick={() => setIsGenerateModalOpen(true)}
                        className="w-full bg-primary text-primary-foreground"
                        size="default"
                    >
                        <Plus className="mr-2 h-4 w-4" />
                        Generate New City
                    </Button>
                </div>
            )}

            <div className="flex-1 overflow-hidden">
                <CityList
                    setIsGenerateModalOpen={setIsGenerateModalOpen}
                />
            </div>
        </div>
    );
};

export default GenerateCitySidebar;
