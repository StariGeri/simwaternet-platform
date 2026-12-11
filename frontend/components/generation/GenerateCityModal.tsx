import {
  Dialog,
  DialogHeader,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Form,
  FormField,
  FormItem,
  FormLabel,
  FormControl,
  FormDescription,
  FormMessage,
} from "@/components/ui/form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Loader2 } from "lucide-react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { submitCityGeneration } from "@/server/cities";
import {
  CITY_SIZES,
  CITY_STYLES,
  DEFAULT_CITY_SIZE,
  DEFAULT_CITY_STYLE,
  MAX_CITY_SEED,
  kilometres,
} from "@/lib/city-options";
import { useToast } from "@/hooks/use-toast";
import { useJobStore } from "@/stores/job-store";
import { cn } from "@/lib/utils";

interface GenerateCityModalProps {
  isGenerateModalOpen: boolean;
  setIsGenerateModalOpen: (isOpen: boolean) => void;
}

const formSchema = z.object({
  name: z.string().trim().min(1, { message: "A city needs a name" }).max(100, { message: "At most 100 characters" }),
  template: z.enum(["default", "historic", "mountain", "metropolis"]),
  size: z.number(),
  // An empty field means: let the generator pick.
  seed: z
    .string()
    .trim()
    .refine((value) => value === "" || /^\d+$/.test(value), { message: "A whole number, or empty for a random city" })
    .refine((value) => value === "" || Number(value) <= MAX_CITY_SEED, { message: `At most ${MAX_CITY_SEED}` }),
});

type FormValues = z.infer<typeof formSchema>;

const DEFAULTS: FormValues = {
  name: "",
  template: DEFAULT_CITY_STYLE,
  size: DEFAULT_CITY_SIZE,
  seed: "",
};

/**
 * Asks for a city. A worker generates it in the background, which takes from
 * seconds to a minute, so the dialog closes as soon as the request has been
 * accepted. JobFollower follows the job from there, the city list
 * shows how far it is, and the user is told when it is ready.
 */
const GenerateCityModal = ({ setIsGenerateModalOpen, isGenerateModalOpen }: GenerateCityModalProps) => {
  const { toast } = useToast();
  const track = useJobStore((state) => state.track);
  // only while the request is on its way; the generation itself does not hold the form
  const [isSubmitting, setIsSubmitting] = useState(false);

  const form = useForm<FormValues>({ resolver: zodResolver(formSchema), defaultValues: DEFAULTS });

  const onSubmit = async (values: FormValues) => {
    const name = values.name.trim();
    setIsSubmitting(true);
    const submitted = await submitCityGeneration({
      name,
      template: values.template,
      size: values.size,
      seed: values.seed === "" ? undefined : Number(values.seed),
    });
    setIsSubmitting(false);

    if (!submitted.success) {
      if (submitted.statusCode === 409) {
        // the name is taken: say so at the field, the rest of the form stays
        form.setError("name", { type: "manual", message: submitted.error }, { shouldFocus: true });
        return;
      }
      toast({ title: "Generation failed", description: submitted.error, variant: "destructive" });
      return;
    }

    track(submitted.data);
    setIsGenerateModalOpen(false);
    form.reset(DEFAULTS);
    toast({
      title: `Generating "${name}"`,
      description: "The city list shows how far it is. You will be told here when it is ready.",
    });
  };

  return (
    <Dialog open={isGenerateModalOpen} onOpenChange={setIsGenerateModalOpen}>
      <DialogContent className="sm:max-w-[600px] max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Generate a city</DialogTitle>
          <DialogDescription>
            A city is generated procedurally: streets and buildings in the chosen style, and a water
            network that follows the streets and connects every building.
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6 py-2">
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Name</FormLabel>
                  <FormControl>
                    <Input placeholder="For example: Riverside" autoComplete="off" disabled={isSubmitting} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="template"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Style</FormLabel>
                  <FormControl>
                    <RadioGroup
                      onValueChange={field.onChange}
                      value={field.value}
                      disabled={isSubmitting}
                      className="grid grid-cols-1 sm:grid-cols-2 gap-3"
                    >
                      {CITY_STYLES.map((style) => (
                        <label
                          key={style.value}
                          htmlFor={`style-${style.value}`}
                          className={cn(
                            "flex items-start gap-3 rounded-lg border p-3 cursor-pointer transition-colors hover:bg-muted/50",
                            field.value === style.value && "border-primary bg-primary/5",
                            isSubmitting && "cursor-not-allowed opacity-60",
                          )}
                        >
                          <RadioGroupItem value={style.value} id={`style-${style.value}`} className="mt-0.5" />
                          <span className="space-y-1">
                            <span className="block text-sm font-medium leading-none">{style.label}</span>
                            <span className="block text-xs text-muted-foreground">{style.description}</span>
                          </span>
                        </label>
                      ))}
                    </RadioGroup>
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="size"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Size</FormLabel>
                  <FormControl>
                    <RadioGroup
                      onValueChange={(value) => field.onChange(Number(value))}
                      value={String(field.value)}
                      disabled={isSubmitting}
                      className="grid grid-cols-3 gap-3"
                    >
                      {CITY_SIZES.map((size) => (
                        <label
                          key={size.value}
                          htmlFor={`size-${size.value}`}
                          className={cn(
                            "flex items-center gap-3 rounded-lg border p-3 cursor-pointer transition-colors hover:bg-muted/50",
                            field.value === size.value && "border-primary bg-primary/5",
                            isSubmitting && "cursor-not-allowed opacity-60",
                          )}
                        >
                          <RadioGroupItem value={String(size.value)} id={`size-${size.value}`} />
                          <span className="space-y-1">
                            <span className="block text-sm font-medium leading-none">{size.label}</span>
                            <span className="block text-xs text-muted-foreground">
                              {kilometres(size.value)} × {kilometres(size.value)}
                            </span>
                          </span>
                        </label>
                      ))}
                    </RadioGroup>
                  </FormControl>
                  <FormDescription>
                    A larger area has more streets and buildings, and takes longer to generate and to simulate.
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="seed"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    Seed <span className="font-normal text-muted-foreground">(optional)</span>
                  </FormLabel>
                  <FormControl>
                    <Input
                      inputMode="numeric"
                      placeholder="Empty for a random city"
                      autoComplete="off"
                      disabled={isSubmitting}
                      {...field}
                    />
                  </FormControl>
                  <FormDescription>
                    The same style, size and seed always give the same city. The seed of a city is shown in the list.
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />

            <DialogFooter className="items-center gap-3 sm:justify-between">
              <p className="text-sm text-muted-foreground">
                The city is generated in the background; you can carry on meanwhile.
              </p>
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Sending...
                  </>
                ) : (
                  "Generate city"
                )}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
};

export default GenerateCityModal;
