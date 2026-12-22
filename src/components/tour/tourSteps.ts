import type { Side } from 'driver.js';

export type TourDeviceTab = 'chat' | 'manuals' | 'history' | 'parts';
export type TourThreadMode = 'starter' | 'answer';

export interface TourStep {
  id: string;
  title: string;
  description: string;
  route?: string;
  targetSelector?: string;
  fallbackSelector?: string;
  side?: Side;
  tab?: TourDeviceTab;
  threadMode?: TourThreadMode;
  ensurePdfOpen?: boolean;
  openSectionAdd?: boolean;
  allowInteraction?: boolean;
  hasDemoAction?: boolean;
}

export function buildTourSteps({
  featuredSectionId,
  featuredDeviceId,
}: {
  featuredSectionId: string | null;
  featuredDeviceId: string | null;
}): TourStep[] {
  const steps: TourStep[] = [
    featuredSectionId
      ? {
          id: 'sections-overview',
          title: '1. Choose a Workshop Section',
          description:
            'FixIt organizes appliances, tools, and electronics into dedicated sections (like Home Appliances). Each card tracks devices, ready manuals, and open issues. Click Next to open a section and add an appliance.',
          route: '/sections',
          targetSelector: '[data-tour="sections-grid"]',
          side: 'bottom',
        }
      : {
          id: 'sections-empty',
          title: '1. Create a Section or Load Demo',
          description:
            'No sections exist yet. Click "+ New Section" to create your first area (like Home Appliances), or load a sample section and demo appliance below to explore the full tour.',
          route: '/sections',
          targetSelector: '[data-tour="new-section-btn"]',
          side: 'bottom',
          hasDemoAction: true,
        },
  ];

  if (featuredSectionId) {
    const sectionRoute = `/sections/${featuredSectionId}`;
    steps.push(
      {
        id: 'add-appliance',
        title: '2. Add Your Appliance',
        description:
          'Inside any section, click "Add Device or Issue" to register an appliance, power tool, or repair item.',
        route: sectionRoute,
        targetSelector: '[data-tour="add-device-btn"]',
        openSectionAdd: false,
        side: 'bottom',
      },
      {
        id: 'enter-appliance-details',
        title: '3. Enter Appliance Details & Manual',
        description:
          'Fill in the appliance name, brand, and model number—or attach a PDF manual directly—and click "Save & Open Workspace".',
        route: sectionRoute,
        targetSelector: '[data-tour="add-device-form"]',
        openSectionAdd: true,
        side: 'bottom',
      },
      featuredDeviceId
        ? {
            id: 'open-appliance',
            title: '4. Open the Appliance Workspace',
            description:
              'Once saved, your appliance appears here with manual readiness and thread counts. Let us open an appliance workspace next.',
            route: sectionRoute,
            targetSelector: '[data-tour="device-cards"]',
            openSectionAdd: false,
            side: 'top',
          }
        : {
            id: 'empty-appliance-prompt',
            title: '4. Add an Appliance to Unlock the Full Tour',
            description:
              'No appliances are saved yet. Add your first appliance above, or load a sample demo appliance now to continue into the Manuals, Ask AI, History, and Parts tabs.',
            route: sectionRoute,
            targetSelector: '[data-tour="device-cards"]',
            openSectionAdd: false,
            side: 'top',
            hasDemoAction: true,
          }
    );
  }

  if (featuredDeviceId) {
    const deviceRoute = `/devices/${featuredDeviceId}`;
    steps.push(
      {
        id: 'upper-right-manuals-tab',
        title: '5. Manuals Tab (Upper Right)',
        description:
          'Use the Manuals tab in the upper-right navigation bar to upload a PDF manual or search online for your appliance manual.',
        route: deviceRoute,
        tab: 'chat',
        targetSelector: '[data-tour="tab-manuals"]',
        side: 'bottom',
      },
      {
        id: 'internet-manual-finder',
        title: '6. Search & Import Official Manuals',
        description:
          'Click "Find Manuals" to search manufacturer domains, iFixit, and Internet Archive by model number, verify matches, and import into your RAG knowledge base—or upload a PDF on the left.',
        route: deviceRoute,
        tab: 'manuals',
        targetSelector: '[data-tour="manual-finder"]',
        fallbackSelector: '[data-tour="tab-manuals"]',
        side: 'left',
      },
      {
        id: 'upper-right-ask-ai-tab',
        title: '7. Ask AI Tab (Upper Right)',
        description:
          'Switch to the Ask AI tab in the upper-right bar for interactive troubleshooting—combining issue threads, pre-typed questions, grounded solutions, and the side-by-side manual PDF viewer.',
        route: deviceRoute,
        tab: 'chat',
        targetSelector: '[data-tour="tab-chat"]',
        side: 'bottom',
      },
      {
        id: 'select-pretyped-question',
        title: '8. Select a Pre-Typed Question',
        description:
          'In Ask AI, click any pre-typed starter question (startup, error codes, maintenance, or noise issues)—or type your own below. Click Next to preview a grounded answer.',
        route: deviceRoute,
        tab: 'chat',
        threadMode: 'starter',
        allowInteraction: true,
        targetSelector: '[data-tour="starter-questions"]',
        fallbackSelector: '[data-tour="chat-feed"]',
        side: 'bottom',
      },
      {
        id: 'show-grounded-answer',
        title: '9. View the Grounded Answer',
        description:
          'FixIt fuses your indexed manual with live iFixit & web guides into an interactive Checklist, Mermaid Flowchart, Animated Visual Player with voice narration, and Text view.',
        route: deviceRoute,
        tab: 'chat',
        threadMode: 'answer',
        targetSelector: '[data-tour="solution-modes"]',
        fallbackSelector: '[data-tour="chat-feed"]',
        side: 'bottom',
      },
      {
        id: 'cited-manual-viewer',
        title: '10. Inspect Cited Manual Pages',
        description:
          'Click any "[Manual p.XX]" citation in the answer to jump straight to that exact page in the PDF viewer—with Fit-Width scaling and an Expand toggle for detailed diagrams.',
        route: deviceRoute,
        tab: 'chat',
        threadMode: 'answer',
        ensurePdfOpen: true,
        targetSelector: '[data-tour="pdf-viewer"]',
        fallbackSelector: '[data-tour="chat-composer"]',
        side: 'left',
      },
      {
        id: 'upper-right-history-tab',
        title: '11. History Tab (Upper Right)',
        description:
          'Open the History tab in the upper-right bar anytime to review the complete troubleshooting and repair log across all open and resolved issue threads.',
        route: deviceRoute,
        tab: 'chat',
        targetSelector: '[data-tour="tab-history"]',
        side: 'bottom',
      },
      {
        id: 'repair-history-log',
        title: '12. Complete Troubleshooting & Repair Log',
        description:
          'Every question asked, diagnosis summary, status badge (open or resolved), and message count is stored permanently here—click "Open Thread" on any entry to jump back in.',
        route: deviceRoute,
        tab: 'history',
        targetSelector: '[data-tour="history-log"]',
        fallbackSelector: '[data-tour="tab-history"]',
        side: 'top',
      },
      {
        id: 'upper-right-parts-tab',
        title: '13. Parts Tab (Upper Right)',
        description:
          'Use the Parts tab in the upper-right bar to search for replacement parts by name or OEM part number and track saved parts on the device record.',
        route: deviceRoute,
        tab: 'history',
        targetSelector: '[data-tour="tab-parts"]',
        side: 'bottom',
      },
      {
        id: 'replacement-parts-finder',
        title: '14. Replacement Parts Finder',
        description:
          'Search replacement parts to compare live offers and store links (Amazon, eBay, Home Depot, Walmart, RepairClinic), and save OEM part numbers directly to this appliance.',
        route: deviceRoute,
        tab: 'parts',
        targetSelector: '[data-tour="parts-finder"]',
        fallbackSelector: '[data-tour="tab-parts"]',
        side: 'bottom',
      }
    );
  }

  return steps;
}
