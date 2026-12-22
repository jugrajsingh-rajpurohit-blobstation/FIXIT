import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { checkDatabaseReady, getWorkspaceContext } from '@/lib/db/workshop';
import type { CitationSource, StructuredSolution } from '@/types/database';

async function buildDemoManualPdf(): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);

  // Page 1: Safety & Air Filter Cleaning
  const page1 = pdfDoc.addPage([595, 842]);
  page1.drawText('Mitsubishi Split AC (MSY-GZ13VF) - Service & User Guide', {
    x: 50,
    y: 780,
    size: 16,
    font: fontBold,
    color: rgb(0.1, 0.14, 0.22),
  });
  page1.drawText('Page 1 - Safety Precautions & Air Filter Maintenance', {
    x: 50,
    y: 755,
    size: 11,
    font: fontBold,
    color: rgb(0.92, 0.35, 0.05),
  });

  const page1Lines = [
    '1. SAFETY PRECAUTIONS',
    '- Turn OFF the power supply at the main circuit breaker before opening the',
    '  front panel or inspecting internal electrical connectors.',
    '- Do not pull on the power cord or touch control board terminals with wet hands.',
    '',
    '2. AIR CLEANING FILTER MAINTENANCE',
    '- A clogged air cleaning filter reduces airflow and can cause frost buildup on',
    '  the indoor evaporator coil, leading to water dripping when frost melts.',
    '- Open the indoor unit front grille, lift the filter tab, and slide out both filters.',
    '- Vacuum loose dust, rinse gently in lukewarm water, and dry completely in shade',
    '  before reinstalling. Clean filters every 2 to 4 weeks during heavy cooling use.',
  ];
  page1Lines.forEach((line, idx) => {
    page1.drawText(line, {
      x: 50,
      y: 710 - idx * 20,
      size: 11,
      font: line.startsWith('1.') || line.startsWith('2.') ? fontBold : fontRegular,
      color: rgb(0.15, 0.18, 0.24),
    });
  });

  // Page 2: Drain Hose & Condensation Troubleshooting
  const page2 = pdfDoc.addPage([595, 842]);
  page2.drawText('Mitsubishi Split AC (MSY-GZ13VF) - Service & User Guide', {
    x: 50,
    y: 780,
    size: 16,
    font: fontBold,
    color: rgb(0.1, 0.14, 0.22),
  });
  page2.drawText('Page 2 - Condensate Drain Hose & Water Leak Diagnostics', {
    x: 50,
    y: 755,
    size: 11,
    font: fontBold,
    color: rgb(0.92, 0.35, 0.05),
  });

  const page2Lines = [
    '3. CONDENSATE DRAIN HOSE INSPECTION',
    '- Water dripping from the indoor unit is commonly caused by a kinked, clogged,',
    '  or improperly sloped condensate drain hose.',
    '- Verify the drain pan outlet is clear of algae or dust buildup.',
    '- Check that the exterior drain hose slopes continuously downward with no dips',
    '  and that the outlet tip is not submerged in standing water.',
    '',
    '4. POST-SERVICE VERIFICATION',
    '- Restore breaker power and run the unit in Cool mode for 15 minutes.',
    '- Confirm steady condensate flow from the outdoor drain line and no indoor drips.',
  ];
  page2Lines.forEach((line, idx) => {
    page2.drawText(line, {
      x: 50,
      y: 710 - idx * 20,
      size: 11,
      font: line.startsWith('3.') || line.startsWith('4.') ? fontBold : fontRegular,
      color: rgb(0.15, 0.18, 0.24),
    });
  });

  return pdfDoc.save();
}

export async function POST(req: Request) {
  const { supabase, user } = await getWorkspaceContext();
  if (!supabase || !user) {
    return NextResponse.json(
      { error: 'Database not configured' },
      { status: 503 }
    );
  }

  await checkDatabaseReady();

  // If an appliance already exists, return it instead of duplicating demo data.
  const { data: existingDevices } = await supabase
    .from('devices')
    .select('id, section_id')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false })
    .limit(1);

  if (existingDevices && existingDevices.length > 0) {
    return NextResponse.json({
      sectionId: existingDevices[0].section_id,
      deviceId: existingDevices[0].id,
      alreadyExists: true,
    });
  }

  let requestedSectionId: string | undefined;
  try {
    const body = (await req.json()) as { sectionId?: string };
    requestedSectionId = body?.sectionId;
  } catch {
    requestedSectionId = undefined;
  }

  let sectionId: string | null = null;
  if (requestedSectionId) {
    const { data: sec } = await supabase
      .from('sections')
      .select('id')
      .eq('id', requestedSectionId)
      .eq('user_id', user.id)
      .maybeSingle();
    sectionId = sec?.id ?? null;
  }

  if (!sectionId) {
    const { data: firstSec } = await supabase
      .from('sections')
      .select('id')
      .eq('user_id', user.id)
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle();
    sectionId = firstSec?.id ?? null;
  }

  if (!sectionId) {
    const { data: createdSec, error: secErr } = await supabase
      .from('sections')
      .insert({
        user_id: user.id,
        name: 'Home Appliances',
        icon: 'washing-machine',
        description: 'Washers, dryers, refrigerators, dishwashers, microwaves',
      })
      .select('id')
      .single();

    if (secErr || !createdSec) {
      return NextResponse.json(
        { error: secErr?.message ?? 'Failed to resolve section' },
        { status: 500 }
      );
    }
    sectionId = createdSec.id;
  }

  const { data: device, error: devErr } = await supabase
    .from('devices')
    .insert({
      section_id: sectionId,
      user_id: user.id,
      name: 'Mitsubishi AC (Demo)',
      brand: 'Mitsubishi',
      model_number: 'MSY-GZ13VF',
      normalized_model: 'MSYGZ13VF',
      category: 'Split Air Conditioner',
      notes: 'Sample demo appliance created by the FixIt Product Tour.',
    })
    .select('id')
    .single();

  if (devErr || !device) {
    return NextResponse.json(
      { error: devErr?.message ?? 'Failed to create demo appliance' },
      { status: 500 }
    );
  }

  const pdfBytes = await buildDemoManualPdf();
  const sha256 = crypto.createHash('sha256').update(pdfBytes).digest('hex');
  const storagePath = `${user.id}/${device.id}/demo-manual.pdf`;

  const { error: uploadErr } = await supabase.storage
    .from('manuals')
    .upload(storagePath, pdfBytes, {
      contentType: 'application/pdf',
      upsert: true,
    });

  const { data: manual, error: manualErr } = await supabase
    .from('manuals')
    .insert({
      device_id: device.id,
      user_id: user.id,
      source_type: 'upload',
      title: 'Mitsubishi MSY-GZ13VF Service & User Guide',
      storage_path: uploadErr ? null : storagePath,
      file_sha256: sha256,
      page_count: 2,
      chunk_count: 2,
      ocr_page_count: 0,
      covered_models: ['MSY-GZ13VF', 'MSYGZ13VF'],
      doc_type: 'user',
      status: 'ready',
    })
    .select('id')
    .single();

  if (!manualErr && manual) {
    const unitVector = Array.from({ length: 768 }, (_, i) => (i === 0 ? 1 : 0));
    await supabase.from('manual_chunks').insert([
      {
        manual_id: manual.id,
        device_id: device.id,
        user_id: user.id,
        chunk_index: 0,
        page_start: 1,
        page_end: 1,
        section_path: 'Safety & Air Filter Maintenance',
        chunk_type: 'procedure',
        content:
          'Turn OFF power at the circuit breaker before opening the front panel. A clogged air filter restricts airflow and causes frost buildup on the coil, resulting in water dripping when it melts. Rinse filters in lukewarm water and dry in shade.',
        token_count: 42,
        embedding: unitVector,
      },
      {
        manual_id: manual.id,
        device_id: device.id,
        user_id: user.id,
        chunk_index: 1,
        page_start: 2,
        page_end: 2,
        section_path: 'Condensate Drain Hose Diagnostics',
        chunk_type: 'procedure',
        content:
          'Water dripping from the indoor unit is commonly caused by a kinked, clogged, or improperly sloped condensate drain hose. Clear the drain pan outlet, verify continuous downward slope, and test in Cool mode for 15 minutes.',
        token_count: 38,
        embedding: unitVector,
      },
    ]);
  }

  const demoSolution: StructuredSolution = {
    safety_warnings: [
      'Turn OFF the power supply at the main circuit breaker before opening the front panel or inspecting internal wiring [Manual p.1].',
    ],
    recommend_professional: false,
    diagnosis_summary: [
      {
        cause: 'Clogged air cleaning filter causing coil frost & meltwater drip',
        likelihood: 'high',
        explanation:
          'Restricted airflow freezes condensation on the evaporator coil; when the frost melts, water can overflow the drip tray [Manual p.1].',
      },
      {
        cause: 'Blocked or poorly sloped condensate drain hose',
        likelihood: 'medium',
        explanation:
          'Debris or kinks in the drain hose prevent condensation from exiting outdoors, causing indoor leaks [Manual p.2].',
      },
    ],
    tools_required: ['Phillips screwdriver', 'Soft vacuum brush'],
    steps: [
      {
        step_number: 1,
        title: 'Turn Off Breaker Power',
        instruction:
          'Switch OFF the air conditioner circuit breaker before opening the front grille.',
        source: 'manual',
        citation: 'Manual p.1',
        cited_page: 1,
        visual_type: 'unplug',
        visual_spec: {
          target: 'Main AC Circuit Breaker',
          action_label: 'Power Off',
        },
      },
      {
        step_number: 2,
        title: 'Inspect & Clean Air Filters',
        instruction:
          'Lift the front panel, slide out both air filters, vacuum dust, rinse with lukewarm water, and air-dry in the shade.',
        source: 'manual',
        citation: 'Manual p.1',
        cited_page: 1,
        visual_type: 'clean',
        visual_spec: {
          target: 'Indoor Air Filters',
          action_label: 'Rinse & Dry',
        },
      },
      {
        step_number: 3,
        title: 'Clear & Check Condensate Drain Hose',
        instruction:
          'Inspect the drain pan outlet and outdoor drain hose for blockages, kinks, or upward dips.',
        source: 'manual',
        citation: 'Manual p.2',
        cited_page: 2,
        visual_type: 'inspect',
        visual_spec: {
          target: 'Condensate Drain Hose',
          action_label: 'Check Flow',
        },
      },
      {
        step_number: 4,
        title: 'Restore Power & Test Cooling',
        instruction:
          'Reinstall dry filters, restore power, and run Cool mode for 15 minutes while verifying steady outdoor drainage.',
        source: 'manual',
        citation: 'Manual p.2',
        cited_page: 2,
        visual_type: 'test',
        visual_spec: {
          target: 'Cool Mode Test',
          action_label: 'Run 15 min',
        },
      },
    ],
    needed_parts: [],
    mermaid_flowchart: `flowchart TD
  A[Water dripping from AC] --> B[Turn off breaker]
  B --> C{Are air filters clogged?}
  C -- Yes --> D[Rinse & dry filters]
  C -- No --> E[Inspect drain pan & hose]
  D --> E
  E --> F[Verify downward slope & clear clog]
  F --> G[Run Cool mode 15m & confirm no drips]`,
    confidence: 'high',
    not_in_manual: [],
  };

  const demoSources: CitationSource[] = manual
    ? [
        {
          kind: 'manual',
          label: 'Manual p.1 — Safety & Filter Cleaning',
          manual_id: manual.id,
          page_start: 1,
          page_end: 1,
        },
        {
          kind: 'manual',
          label: 'Manual p.2 — Condensate Drain Hose',
          manual_id: manual.id,
          page_start: 2,
          page_end: 2,
        },
      ]
    : [];

  const { data: conv } = await supabase
    .from('conversations')
    .insert({
      device_id: device.id,
      user_id: user.id,
      title: 'Why is water dripping from my indoor AC unit?',
      issue_summary: 'Air filter or condensate drain hose blockage',
      status: 'open',
    })
    .select('id')
    .single();

  if (conv) {
    await supabase.from('messages').insert([
      {
        conversation_id: conv.id,
        user_id: user.id,
        role: 'user',
        content_markdown: 'Why is water dripping from my indoor AC unit?',
      },
      {
        conversation_id: conv.id,
        user_id: user.id,
        role: 'assistant',
        content_markdown:
          'Turn off the breaker first, then clean the indoor air filters [Manual p.1] and verify the condensate drain hose is unobstructed and sloped downward [Manual p.2].',
        structured_solution: demoSolution,
        sources: demoSources,
      },
    ]);
  }

  return NextResponse.json({
    sectionId,
    deviceId: device.id,
    created: true,
  });
}
