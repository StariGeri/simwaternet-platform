'use client';

import { useState, useMemo } from 'react';
import { Search } from 'lucide-react';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import { SimulationHourData, Junction, Pipe, Sink } from '@/types/simulation';

type ComponentType = 'junction' | 'pipe' | 'sink';
type ComponentUnion = Junction | Pipe | Sink;

interface ComponentSearchProps {
  currentHourData: SimulationHourData | null;
  onComponentSelect: (component: ComponentUnion, type: ComponentType) => void;
  disabled?: boolean;
}

export const ComponentSearch = ({ 
  currentHourData, 
  onComponentSelect,
  disabled = false 
}: ComponentSearchProps) => {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');

  // Combine all components into searchable items
  const searchableComponents = useMemo(() => {
    if (!currentHourData) return [];

    const items: Array<{ id: string; type: ComponentType; component: ComponentUnion; label: string }> = [];

    // Add junctions
    currentHourData.junctions.forEach(junction => {
      items.push({
        id: junction.id,
        type: 'junction',
        component: junction,
        label: `Junction: ${junction.id}`
      });
    });

    // Add pipes
    currentHourData.pipes.forEach(pipe => {
      items.push({
        id: pipe.id,
        type: 'pipe',
        component: pipe,
        label: `Pipe: ${pipe.id}`
      });
    });

    // Add sinks
    currentHourData.sinks.forEach(sink => {
      items.push({
        id: sink.id,
        type: 'sink',
        component: sink,
        label: `Sink: ${sink.id}`
      });
    });

    return items;
  }, [currentHourData]);

  // Filter components based on search
  const filteredComponents = useMemo(() => {
    if (!search) return searchableComponents;
    
    const lowerSearch = search.toLowerCase();
    return searchableComponents.filter(item => 
      item.id.toLowerCase().includes(lowerSearch) ||
      item.label.toLowerCase().includes(lowerSearch)
    );
  }, [searchableComponents, search]);

  const handleSelect = (item: typeof searchableComponents[0]) => {
    onComponentSelect(item.component, item.type);
    setOpen(false);
    setSearch('');
  };

  const getComponentIcon = (type: ComponentType) => {
    switch (type) {
      case 'junction':
        return '🔵'; // Blue circle for junctions
      case 'pipe':
        return '📏'; // Ruler for pipes
      case 'sink':
        return '🔻'; // Diamond for sinks
      default:
        return '•';
    }
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          role="combobox"
          aria-expanded={open}
          className="w-[280px] justify-between bg-background/95 backdrop-blur-sm"
          disabled={disabled || !currentHourData}
        >
          <div className="flex items-center gap-2">
            <Search className="h-4 w-4 opacity-50" />
            <span className="text-muted-foreground">
              {search || 'Search components...'}
            </span>
          </div>
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[280px] p-0" align="start">
        <Command shouldFilter={false}>
          <CommandInput 
            placeholder="Search by ID..." 
            value={search}
            onValueChange={setSearch}
          />
          <CommandList>
            {filteredComponents.length === 0 ? (
              <CommandEmpty>No components found.</CommandEmpty>
            ) : (
              <>
                <CommandGroup heading={`Junctions (${filteredComponents.filter(c => c.type === 'junction').length})`}>
                  {filteredComponents
                    .filter(item => item.type === 'junction')
                    .slice(0, 5)
                    .map(item => (
                      <CommandItem
                        key={`junction-${item.id}`}
                        value={item.id}
                        onSelect={() => handleSelect(item)}
                        className="cursor-pointer"
                      >
                        <span className="mr-2">{getComponentIcon(item.type)}</span>
                        <span className="font-mono text-sm">{item.id}</span>
                      </CommandItem>
                    ))}
                </CommandGroup>

                <CommandGroup heading={`Pipes (${filteredComponents.filter(c => c.type === 'pipe').length})`}>
                  {filteredComponents
                    .filter(item => item.type === 'pipe')
                    .slice(0, 5)
                    .map(item => (
                      <CommandItem
                        key={`pipe-${item.id}`}
                        value={item.id}
                        onSelect={() => handleSelect(item)}
                        className="cursor-pointer"
                      >
                        <span className="mr-2">{getComponentIcon(item.type)}</span>
                        <span className="font-mono text-sm">{item.id}</span>
                      </CommandItem>
                    ))}
                </CommandGroup>

                <CommandGroup heading={`Sinks (${filteredComponents.filter(c => c.type === 'sink').length})`}>
                  {filteredComponents
                    .filter(item => item.type === 'sink')
                    .slice(0, 5)
                    .map(item => (
                      <CommandItem
                        key={`sink-${item.id}`}
                        value={item.id}
                        onSelect={() => handleSelect(item)}
                        className="cursor-pointer"
                      >
                        <span className="mr-2">{getComponentIcon(item.type)}</span>
                        <span className="font-mono text-sm">{item.id}</span>
                      </CommandItem>
                    ))}
                </CommandGroup>

                {filteredComponents.length > 15 && (
                  <div className="p-2 text-xs text-muted-foreground text-center border-t">
                    Showing first 15 results
                  </div>
                )}
              </>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
};
