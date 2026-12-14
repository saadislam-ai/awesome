/**
 * Patient-friendly guide to every condition the OpthaAI models screen for,
 * keyed by manifest task key. Used by the /conditions page and available to
 * the analyzer (short summaries, urgency, links to the guide).
 *
 * Writing rules: plain language, medically conservative, no promises about
 * accuracy, and never suggest that an AI result replaces an eye examination.
 * Whatever a condition's usual urgency, its urgency text must never ask
 * someone to wait for the warning signs that need same-day care: sudden loss
 * of vision, a curtain or shadow over vision, a shower of new floaters or
 * flashes, or a new or sudden dark, missing or distorted spot in central
 * vision (tests/urgency.test.ts checks this).
 * The manifest stays the source of truth for which tasks exist: a task with
 * no entry here falls back to its manifest name and description.
 *
 * By Dr. Saad Islam
 */

export type ConditionModality = 'fundus' | 'oct'

/** How soon someone flagged for this condition should be seen (typical case). */
export type UrgencyLevel = 'routine' | 'soon' | 'prompt' | 'urgent' | 'emergency'

export interface ConditionContent {
  /** Manifest task key, e.g. "dr". */
  key: string
  modality: ConditionModality
  /** Display title (the manifest name is preferred when available). */
  title: string
  /** Other names people may know it by. */
  aka?: string[]
  /** One or two sentences, patient friendly (shown in result cards and lists). */
  summary: string
  /** What it is (one or more short paragraphs). */
  whatItIs: string[]
  symptoms: string[]
  /** Optional note after the symptom list (e.g. "often no symptoms early"). */
  symptomsNote?: string
  riskFactors: string[]
  diagnosis: string
  treatment: string
  /**
   * How soon, with the guide's advice. `when` and `title` are needed only
   * when the time frame or the professional differ from those of the level
   * (analyzer advice.ts CHECK_WHEN and the next-step titles): `when` is the
   * time frame in words that follow "checked" ("by an eye care professional
   * within one to two weeks"), `title` the next-step title. Both must state
   * the same time frame as `text` (tests/analyzer.test.ts checks this).
   */
  urgency: { level: UrgencyLevel; text: string; when?: string; title?: string }
  /** Image features typical of the condition that the model has learned to respond to. */
  aiLooksFor: string
  /**
   * Specific limitation of image-based screening for this condition. Do not
   * describe a task as experimental here: that status comes from the manifest
   * (`experimental`, `experimental_reason`) and is rendered separately.
   */
  imageLimit?: string
  /**
   * Public patient information from authoritative organizations, for further
   * reading. Every URL was opened and checked when it was added (see
   * CONDITIONS_CONTENT_UPDATED); these are reading suggestions, not a claim
   * that anyone reviewed this guide.
   */
  sources?: ConditionSource[]
}

/** A page of public patient information about a condition. */
export interface ConditionSource {
  /** Organization that publishes the page, e.g. "National Eye Institute (US)". */
  publisher: string
  /** Page title (shortened where needed). */
  title: string
  url: string
  /** Why the page is relevant, when the title does not say it (e.g. a cause of the condition). */
  note?: string
}

/** Month and year the guide texts and sources were last updated (shown on /conditions). */
export const CONDITIONS_CONTENT_UPDATED = 'December 2026'

/** Short label of each urgency level. */
export const URGENCY_LABEL: Record<UrgencyLevel, string> = {
  routine: 'Routine check',
  soon: 'See a professional soon (weeks)',
  prompt: 'Prompt care (within days)',
  urgent: 'Urgent (same or next day)',
  emergency: 'Emergency (same day)',
}

// ---------------------------------------------------------------------------
// Fundus photo conditions
// ---------------------------------------------------------------------------

const fundus: ConditionContent[] = [
  {
    key: 'dr',
    modality: 'fundus',
    title: 'Diabetic retinopathy',
    aka: ['DR', 'diabetic eye disease'],
    summary:
      'Damage to the small blood vessels of the retina caused by diabetes. It often has no symptoms until it is advanced, which is why people with diabetes need regular retinal checks.',
    whatItIs: [
      'Over time, high blood sugar can damage the tiny blood vessels of the retina, the light-sensitive layer at the back of the eye. Damaged vessels can bulge, leak blood or fluid, or close off.',
      'In the early (non-proliferative) stages the changes are small. In the advanced (proliferative) stage the retina grows fragile new blood vessels that can bleed into the eye or pull on the retina. Fluid can also collect in the central retina (diabetic macular edema) at any stage.',
    ],
    symptoms: [
      'Blurred or fluctuating vision',
      'New dark spots or floaters',
      'Dark or empty areas in your vision',
      'Sudden loss of vision (from bleeding inside the eye)',
    ],
    symptomsNote: 'Early diabetic retinopathy usually causes no symptoms at all.',
    riskFactors: [
      'Having diabetes for many years (type 1 or type 2)',
      'Blood sugar that is often high',
      'High blood pressure and high cholesterol',
      'Kidney disease',
      'Pregnancy in people with diabetes',
      'Smoking',
    ],
    diagnosis:
      'Diabetic eye screening with retinal photographs, or a dilated eye examination by an optometrist or ophthalmologist. An OCT scan checks for swelling of the central retina, and fluorescein angiography is sometimes used to look at blood flow.',
    treatment:
      'Good control of blood sugar, blood pressure and cholesterol slows the disease at every stage. Advanced disease and macular edema are treated by eye specialists with injections of anti-VEGF medicines into the eye, laser treatment, steroid implants or, for bleeding or scar tissue, surgery (vitrectomy). Treatment works best before vision is lost.',
    urgency: {
      level: 'soon',
      text: 'If the result suggests diabetic retinopathy, arrange a retinal examination with an eye care professional within a few weeks, or sooner if your vision has changed. If it suggests severe or proliferative (advanced) diabetic retinopathy, see an eye care professional within days, no later than about two weeks. Everyone with diabetes should have a retinal check at least as often as their care team recommends, usually every one to two years. Sudden loss of vision, or a sudden shower of new floaters, needs emergency care the same day.',
    },
    aiLooksFor:
      'Microaneurysms (tiny red dots), dot and blot hemorrhages, hard exudates (bright yellow deposits), cotton wool spots (pale fluffy patches), beaded veins and abnormal new vessels. The fundus model also estimates the severity grade on the five-step international scale: no DR, mild, moderate or severe non-proliferative, and proliferative.',
    imageLimit:
      'A single photo of the central retina can miss changes in the periphery, and it cannot measure retinal swelling the way an OCT scan can. The model also often misses mild (early) diabetic retinopathy, which shows only a few tiny changes, so a Low result does not rule it out: keep up your regular diabetic eye screening.',
    sources: [
      { publisher: 'National Eye Institute (US)', title: 'Diabetic retinopathy', url: 'https://www.nei.nih.gov/eye-health-information/eye-conditions-and-diseases/diabetic-retinopathy' },
      { publisher: 'NHS (UK)', title: 'Diabetic retinopathy', url: 'https://www.nhs.uk/conditions/diabetic-retinopathy/' },
      { publisher: 'American Academy of Ophthalmology', title: 'What is diabetic retinopathy?', url: 'https://www.aao.org/eye-health/diseases/what-is-diabetic-retinopathy' },
    ],
  },
  {
    key: 'glaucoma',
    modality: 'fundus',
    title: 'Glaucoma (suspect)',
    aka: ['glaucomatous optic neuropathy'],
    summary:
      'A group of diseases that slowly damage the optic nerve, often without symptoms until side vision is lost. A photo can only raise suspicion: confirming glaucoma needs eye pressure, visual field and nerve tests.',
    whatItIs: [
      'Glaucoma damages the optic nerve, the cable that carries signals from the eye to the brain. It is often, but not always, linked to raised pressure inside the eye. Lost nerve fibers do not grow back, so the vision that is lost cannot be restored, but treatment can slow or stop further damage.',
      'The most common type (open-angle glaucoma) develops slowly and painlessly. A less common type (acute angle-closure glaucoma) can start suddenly and is an emergency.',
    ],
    symptoms: [
      'Usually none in the early stages',
      'Gradual, patchy loss of side (peripheral) vision',
      'Tunnel vision in advanced disease',
      'Acute angle-closure: sudden severe eye pain, red eye, headache, nausea or vomiting, blurred vision and halos around lights',
    ],
    riskFactors: [
      'Age (risk rises after 40)',
      'A parent, brother or sister with glaucoma',
      'Raised eye pressure',
      'African, Caribbean or Hispanic ancestry (open-angle glaucoma) and East Asian ancestry (angle-closure glaucoma)',
      'High short-sightedness (myopia)',
      'Long-term use of steroid medicines',
    ],
    diagnosis:
      'A full glaucoma assessment combines eye pressure measurement (tonometry), examination of the optic nerve, a visual field test, an OCT scan of the nerve fiber layer and an examination of the eye\'s drainage angle (gonioscopy).',
    treatment:
      'Treatment lowers eye pressure: daily eye drops, laser treatment (such as selective laser trabeculoplasty) or surgery. Glaucoma needs lifelong monitoring.',
    urgency: {
      level: 'soon',
      text: 'A suspicious optic nerve should be checked with a full glaucoma assessment within a few weeks. If you have a sudden painful red eye with blurred vision, halos, headache or vomiting, seek emergency care immediately.',
    },
    aiLooksFor:
      'The appearance of the optic disc: a large or deep cup compared with the size of the disc, thinning or notching of the rim of nerve tissue, small hemorrhages at the disc edge and nerve fiber layer defects.',
    imageLimit:
      'Glaucoma cannot be diagnosed from a photo alone. Large but healthy optic discs can look suspicious, and early glaucoma can look normal.',
    sources: [
      { publisher: 'National Eye Institute (US)', title: 'Glaucoma', url: 'https://www.nei.nih.gov/eye-health-information/eye-conditions-and-diseases/glaucoma' },
      { publisher: 'NHS (UK)', title: 'Glaucoma', url: 'https://www.nhs.uk/conditions/glaucoma/' },
      { publisher: 'American Academy of Ophthalmology', title: 'What is glaucoma?', url: 'https://www.aao.org/eye-health/diseases/what-is-glaucoma' },
    ],
  },
  {
    key: 'amd',
    modality: 'fundus',
    title: 'Age-related macular degeneration',
    aka: ['AMD', 'ARMD', 'macular degeneration'],
    summary:
      'Age-related wear of the macula, the part of the retina used for reading and recognizing faces. Early stages are often silent; the "wet" form can cause rapid central vision loss and needs prompt treatment.',
    whatItIs: [
      'The macula is the small central part of the retina that gives sharp, detailed vision. In AMD it slowly degenerates with age. Side vision is usually preserved, so AMD does not cause total blindness, but it can make reading, driving and recognizing faces difficult.',
      'Dry AMD is the common form: deposits called drusen build up and, in late stages, patches of retina waste away (geographic atrophy). Wet (neovascular) AMD is less common but more sudden: abnormal blood vessels grow under the macula and leak fluid or blood.',
    ],
    symptoms: [
      'Blurred central vision, or needing more light to read',
      'Straight lines looking wavy or bent',
      'A dark, blurry or empty area in the center of vision',
      'Colors looking less bright',
    ],
    symptomsNote: 'Early AMD often causes no symptoms. Sudden distortion can be a sign of wet AMD.',
    riskFactors: [
      'Age over 50',
      'Smoking (the most important risk you can change)',
      'Family history of AMD',
      'European ancestry',
      'Heart and blood vessel disease, high blood pressure',
    ],
    diagnosis:
      'A dilated eye examination, retinal photographs and an OCT scan of the macula. Fluorescein angiography or OCT angiography may be used to look for leaking vessels. An Amsler grid helps people check their own central vision at home.',
    treatment:
      'Wet AMD is treated with repeated anti-VEGF injections into the eye, which work best when started early. For dry AMD, stopping smoking and a healthy diet help; specific vitamin and mineral supplements (the AREDS2 formula) can slow progression in people with intermediate or late AMD when advised by an eye care professional. Some countries offer newer treatments for geographic atrophy. Low-vision aids help make the most of remaining sight.',
    urgency: {
      level: 'soon',
      text: 'Arrange an eye examination within a few weeks if the result suggests AMD. If you notice new or sudden distortion, a sudden dark spot or a new loss of central vision, seek same-day eye care, because wet AMD needs treatment as soon as possible.',
    },
    aiLooksFor:
      'Drusen (small yellow deposits) around the macula, pigment clumping or loss, sharply bordered pale areas of atrophy, and hemorrhage or scarring at the center of the retina.',
    imageLimit:
      'A color photo cannot show for certain whether AMD is dry or wet: fluid leaking under the macula is seen on an OCT scan, not on a photo. Small drusen and other early changes are easy to miss, so a Low result does not rule out AMD, including early wet AMD. Whatever the result, new distortion or a new dark spot in your central vision needs same-day eye care.',
    sources: [
      { publisher: 'National Eye Institute (US)', title: 'Age-related macular degeneration', url: 'https://www.nei.nih.gov/eye-health-information/eye-conditions-and-diseases/age-related-macular-degeneration' },
      { publisher: 'NHS (UK)', title: 'Age-related macular degeneration (AMD)', url: 'https://www.nhs.uk/conditions/age-related-macular-degeneration-amd/' },
      { publisher: 'American Academy of Ophthalmology', title: 'What is macular degeneration?', url: 'https://www.aao.org/eye-health/diseases/amd-macular-degeneration' },
    ],
  },
  {
    key: 'cataract',
    modality: 'fundus',
    title: 'Cataract / media opacity',
    aka: ['cloudy lens', 'media opacity'],
    summary:
      'Clouding of the natural lens of the eye (or of other clear parts of the eye) that makes vision, and retinal photos, hazy. Very common with age and treatable with surgery.',
    whatItIs: [
      'The lens sits behind the colored iris and focuses light onto the retina. With age it gradually becomes cloudy: this is a cataract. Other clear parts of the eye, such as the cornea or the vitreous gel, can also become cloudy (media opacity).',
      'Because the camera looks through these clear structures, a cataract makes the retinal photo look hazy and washed out. That haze is what the model detects.',
    ],
    symptoms: [
      'Gradually cloudy, blurry or dim vision',
      'Glare and halos around lights, especially when driving at night',
      'Colors looking faded or yellowish',
      'Frequent changes in glasses prescription',
    ],
    riskFactors: [
      'Older age',
      'Diabetes',
      'Smoking',
      'Long-term use of steroid medicines',
      'Previous eye injury, inflammation or eye surgery',
      'Long-term exposure to sunlight (UV)',
    ],
    diagnosis: 'A vision test and an examination of the lens with a slit lamp microscope by an optometrist or ophthalmologist.',
    treatment:
      'Early on, updated glasses and brighter lighting can help. When a cataract affects daily life, surgery replaces the cloudy lens with a clear artificial lens. It is one of the most common and successful operations in medicine.',
    urgency: {
      level: 'routine',
      text: 'Usually not urgent: arrange a routine eye examination. Sudden clouding or loss of vision needs emergency eye care the same day.',
    },
    aiLooksFor:
      'Overall haziness of the photo, low contrast and blurred detail of the retinal blood vessels and optic disc.',
    imageLimit:
      'A blurry or out-of-focus photo can look like a cataract, so this result depends strongly on image quality. A cataract also makes the rest of the retina harder to assess.',
    sources: [
      { publisher: 'National Eye Institute (US)', title: 'Cataracts', url: 'https://www.nei.nih.gov/eye-health-information/eye-conditions-and-diseases/cataracts' },
      { publisher: 'NHS (UK)', title: 'Cataracts in adults', url: 'https://www.nhs.uk/conditions/cataracts/' },
      { publisher: 'American Academy of Ophthalmology', title: 'What are cataracts?', url: 'https://www.aao.org/eye-health/diseases/what-are-cataracts' },
    ],
  },
  {
    key: 'myopia',
    modality: 'fundus',
    title: 'Pathologic myopia',
    aka: ['high myopia', 'degenerative myopia', 'myopic maculopathy'],
    summary:
      'Degenerative changes at the back of the eye caused by high short-sightedness, where the eyeball is longer than normal and the retina is stretched thin.',
    whatItIs: [
      'Short-sightedness (myopia) is very common and usually just needs glasses or contact lenses. In high myopia the eyeball grows longer than normal, and the retina and the layers under it stretch and thin.',
      'Over the years this stretching can cause thinning and wasting of the retina (pathologic or degenerative myopia), and raises the risk of retinal detachment, abnormal blood vessel growth under the macula (myopic choroidal neovascularization), glaucoma and cataract.',
    ],
    symptoms: [
      'Blurry distance vision without glasses',
      'Gradual loss or distortion of central vision in pathologic myopia',
      'Sudden distortion or a dark spot in central vision (possible myopic neovascularization)',
      'Flashes, new floaters or a curtain over vision (possible retinal detachment)',
    ],
    riskFactors: [
      'A high degree of myopia (strong glasses prescription)',
      'Myopia that started at a young age',
      'Parents with myopia',
      'East Asian ancestry',
      'In children: lots of close work and little time outdoors',
    ],
    diagnosis:
      'A dilated retinal examination, retinal photographs, an OCT scan and sometimes a measurement of the length of the eye.',
    treatment:
      'Glasses or contact lenses correct the focus but not the stretching. Regular retinal checks find complications early: anti-VEGF injections treat myopic neovascularization, and laser or surgery treats retinal tears and detachments. In children, myopia control treatments (special lenses or low-dose atropine eye drops) can slow progression.',
    urgency: {
      level: 'routine',
      text: 'Arrange regular eye examinations as advised, and sooner if your central vision slowly gets worse. New or sudden distortion, a sudden dark spot or a new loss of central vision needs same-day eye care, because it can be a sign of abnormal blood vessel growth under the macula. Flashes, a shower of new floaters or a curtain or shadow over your vision is an emergency.',
    },
    aiLooksFor:
      'A "tigroid" or tessellated retina where the underlying blood vessels show through, a pale crescent of thinning next to the optic disc, a tilted disc, and patches of wasting (atrophy) around the disc and macula.',
    imageLimit:
      'A photo cannot measure how short-sighted an eye is or how long the eyeball has grown, and early stretching changes can look like a normal variation. A Low result does not rule out pathologic myopia or its complications, such as abnormal blood vessels under the macula (best seen on an OCT scan) or thinning and tears in the far edge of the retina, outside the photo. If you are very short-sighted, keep up regular dilated retinal examinations.',
    sources: [
      { publisher: 'American Academy of Ophthalmology', title: 'Pathologic myopia', url: 'https://www.aao.org/eye-health/diseases/pathologic-myopia' },
      { publisher: 'RNIB (UK)', title: 'Pathological myopia', url: 'https://www.rnib.org.uk/your-eyes/eye-conditions-az/pathological-myopia/' },
      { publisher: 'National Eye Institute (US)', title: 'Nearsightedness (myopia)', url: 'https://www.nei.nih.gov/eye-health-information/eye-conditions-and-diseases/nearsightedness-myopia' },
    ],
  },
  {
    key: 'hypertensive',
    modality: 'fundus',
    title: 'Hypertensive retinopathy',
    summary:
      'Changes in the retinal blood vessels caused by high blood pressure. The retina is one of the few places where blood vessels can be seen directly.',
    whatItIs: [
      'Long-term high blood pressure narrows and stiffens the small arteries of the retina. Very high blood pressure can cause bleeding, swelling and, in severe cases, swelling of the optic disc.',
      'These changes are a sign that blood pressure may be affecting blood vessels elsewhere in the body too, such as in the heart, brain and kidneys.',
    ],
    symptoms: [
      'Usually none',
      'Blurred vision or headaches with severely high blood pressure',
    ],
    riskFactors: [
      'High blood pressure, especially if long-standing or poorly controlled',
      'Kidney disease',
      'Diabetes',
      'Smoking',
      'High blood pressure in pregnancy (pre-eclampsia)',
    ],
    diagnosis: 'Blood pressure measurement together with a dilated eye examination or retinal photographs.',
    treatment:
      'Treatment is control of blood pressure by a doctor through lifestyle changes and medicines. Retinal changes often improve as blood pressure is controlled.',
    urgency: {
      level: 'soon',
      when: 'by a doctor soon, with a blood pressure check',
      title: 'Have your blood pressure checked by a doctor soon',
      text: 'Have your blood pressure checked by a doctor soon. Very high blood pressure with headache, vision changes, chest pain, shortness of breath, confusion or weakness is a medical emergency.',
    },
    aiLooksFor:
      'Narrowed arteries, "nicking" where an artery crosses a vein, flame-shaped hemorrhages, cotton wool spots and, in severe cases, a swollen optic disc.',
    imageLimit: 'Similar changes can come from diabetes or other causes, so a photo alone cannot tell them apart.',
    sources: [
      { publisher: 'MedlinePlus (US National Library of Medicine)', title: 'High blood pressure and eye disease', url: 'https://medlineplus.gov/ency/article/000999.htm' },
      { publisher: 'MSD Manual Consumer Version', title: 'Hypertensive retinopathy', url: 'https://www.msdmanuals.com/home/eye-disorders/retinal-disorders/hypertensive-retinopathy' },
      { publisher: 'NHS (UK)', title: 'High blood pressure', url: 'https://www.nhs.uk/conditions/high-blood-pressure/' },
    ],
  },
  {
    key: 'rvo',
    modality: 'fundus',
    title: 'Retinal vein occlusion',
    aka: ['RVO', 'CRVO', 'BRVO', 'eye stroke'],
    summary:
      'A blockage in one of the veins that drain blood from the retina, causing bleeding and swelling. It usually causes sudden, painless blurring in one eye.',
    whatItIs: [
      'When a retinal vein is blocked, blood and fluid back up and leak into the retina. A block in the main vein is a central retinal vein occlusion (CRVO); a block in one of its branches is a branch retinal vein occlusion (BRVO).',
      'The main threats to vision are swelling of the central retina (macular edema) and, later, growth of abnormal new blood vessels. Because it is linked to blood vessel health, it is also a reason to check blood pressure, blood sugar and cholesterol.',
    ],
    symptoms: [
      'Sudden, painless blurring or loss of vision in one eye',
      'Loss of part of the field of vision',
      'Sometimes no symptoms if the center of the retina is spared',
    ],
    riskFactors: [
      'Age over 50',
      'High blood pressure',
      'Diabetes',
      'High cholesterol',
      'Glaucoma or raised eye pressure',
      'Smoking',
      'Some blood clotting and blood disorders',
    ],
    diagnosis:
      'A dilated retinal examination, retinal photographs and an OCT scan for macular edema, sometimes with fluorescein angiography. A doctor will also check for underlying causes such as high blood pressure and diabetes.',
    treatment:
      'Macular edema is treated with anti-VEGF or steroid injections into the eye. Laser treatment is used if abnormal new vessels grow. Managing blood pressure, blood sugar and cholesterol is part of the treatment.',
    urgency: {
      level: 'prompt',
      text: 'See an eye care professional within days. If your vision has suddenly dropped, seek same-day care.',
    },
    aiLooksFor:
      'Flame-shaped and blot hemorrhages fanning out along a vein or across the whole retina, swollen and twisted veins, cotton wool spots and swelling of the optic disc.',
    imageLimit:
      'A small or old branch vein occlusion can leave only subtle changes, and a photo cannot show swelling of the macula (macular edema), the main cause of vision loss, which needs an OCT scan. Similar hemorrhages can come from diabetic or hypertensive retinopathy. A Low result does not rule out a vein occlusion: sudden blurring in one eye needs prompt eye care whatever the result.',
    sources: [
      { publisher: 'American Academy of Ophthalmology', title: 'What is central retinal vein occlusion (CRVO)?', url: 'https://www.aao.org/eye-health/diseases/what-is-central-retinal-vein-occlusion' },
      { publisher: 'American Academy of Ophthalmology', title: 'What is branch retinal vein occlusion (BRVO)?', url: 'https://www.aao.org/eye-health/diseases/what-is-branch-retinal-vein-occlusion' },
      { publisher: 'RNIB (UK)', title: 'Retinal vessel occlusion', url: 'https://www.rnib.org.uk/your-eyes/eye-conditions-az/retinal-vessel-occlusion/' },
    ],
  },
  {
    key: 'disc_edema',
    modality: 'fundus',
    title: 'Optic disc edema',
    aka: ['optic disc swelling', 'papilledema (when caused by raised brain pressure)'],
    summary:
      'Swelling of the optic nerve head. Some causes are serious, such as raised pressure around the brain, so a swollen disc needs urgent medical assessment.',
    whatItIs: [
      'The optic disc is where the optic nerve leaves the eye. It can swell for several reasons: raised pressure around the brain (papilledema), inflammation of the optic nerve (optic neuritis), poor blood supply to the nerve (ischemic optic neuropathy) or very high blood pressure.',
      'Finding the cause matters more than the swelling itself, and some causes need treatment quickly.',
    ],
    symptoms: [
      'Headaches, sometimes worse lying down or in the morning, with nausea',
      'Brief greying or dimming of vision lasting seconds',
      'Double vision',
      'A whooshing sound in the ears in time with the heartbeat',
      'Vision loss, or pain when moving the eye (optic neuritis)',
    ],
    symptomsNote: 'Some people have no symptoms.',
    riskFactors: [
      'Depend on the cause. For example, idiopathic intracranial hypertension is most common in women of childbearing age with obesity and can be triggered by some medicines',
      'Ischemic optic neuropathy is linked to older age and blood vessel risk factors',
      'Very high blood pressure',
    ],
    diagnosis:
      'Examination of both optic discs, OCT of the optic nerve, a visual field test and a blood pressure check. Depending on the findings, brain imaging (MRI or CT) and sometimes a lumbar puncture are needed.',
    treatment: 'Treatment depends on the underlying cause and is directed by eye and neurology specialists.',
    urgency: {
      level: 'urgent',
      text: 'Suspected optic disc swelling should be assessed by a doctor urgently, ideally the same day or the next day. Severe headache with vomiting, confusion, weakness, drowsiness or sudden vision loss is an emergency.',
    },
    aiLooksFor:
      'Blurred or raised margins of the optic disc, blood vessels hidden at the disc edge, and hemorrhages or cotton wool spots around the disc.',
    imageLimit:
      'Some healthy discs look crowded and can mimic swelling (pseudo-papilledema), and mild swelling can be missed.',
    sources: [
      { publisher: 'MSD Manual Consumer Version', title: 'Papilledema', url: 'https://www.msdmanuals.com/home/eye-disorders/optic-nerve-disorders/papilledema' },
      { publisher: 'NHS (UK)', title: 'Intracranial hypertension', url: 'https://www.nhs.uk/conditions/intracranial-hypertension/' },
    ],
  },
  {
    key: 'retinal_detachment',
    modality: 'fundus',
    title: 'Retinal detachment',
    summary:
      'The retina peels away from the back wall of the eye and stops working. It is a sight-threatening emergency that needs same-day care.',
    whatItIs: [
      'The retina normally lies flat against the back of the eye. Most detachments start with a tear in the retina that lets fluid get underneath it. Detachments can also be caused by scar tissue pulling on the retina (for example in advanced diabetic retinopathy) or by fluid leaking under it.',
      'A detached retina loses its supply of oxygen and nutrients. The sooner it is repaired, especially before the center of the retina (the macula) detaches, the better the chance of keeping vision.',
    ],
    symptoms: [
      'Sudden flashes of light',
      'A sudden shower of new floaters (dots, cobwebs or specks)',
      'A dark curtain or shadow spreading across part of your vision',
      'Sudden blurred vision',
    ],
    symptomsNote: 'A retinal detachment is usually painless.',
    riskFactors: [
      'High short-sightedness (myopia)',
      'Previous cataract or other eye surgery',
      'Eye injury',
      'Previous retinal detachment in either eye, or a family history',
      'Advanced diabetic retinopathy (scar tissue)',
    ],
    diagnosis:
      'An urgent dilated examination of the whole retina by an eye specialist, with an ultrasound scan if the view is blocked.',
    treatment:
      'Retinal tears can often be sealed with laser or freezing treatment. A detachment needs surgery, such as a gas bubble procedure (pneumatic retinopexy), a scleral buckle or a vitrectomy.',
    urgency: {
      level: 'emergency',
      text: 'If the result suggests a retinal detachment, or you have flashes, a shower of new floaters or a curtain or shadow over your vision, seek emergency eye care today. Do not wait for an online result.',
    },
    aiLooksFor:
      'Grey, raised or folded areas of retina in which the normal background pattern disappears, sometimes with a visible tear.',
    imageLimit:
      'Many detachments start in the far periphery, outside a standard fundus photo. A Low result never rules out a detachment.',
    sources: [
      { publisher: 'National Eye Institute (US)', title: 'Retinal detachment', url: 'https://www.nei.nih.gov/eye-health-information/eye-conditions-and-diseases/retinal-detachment' },
      { publisher: 'NHS (UK)', title: 'Detached retina (retinal detachment)', url: 'https://www.nhs.uk/conditions/detached-retina-retinal-detachment/' },
      { publisher: 'American Academy of Ophthalmology', title: 'Detached retina', url: 'https://www.aao.org/eye-health/diseases/detached-torn-retina' },
    ],
  },
  {
    key: 'retinitis_pigmentosa',
    modality: 'fundus',
    title: 'Retinitis pigmentosa',
    aka: ['RP', 'inherited retinal dystrophy'],
    summary:
      'A group of inherited conditions in which the light-sensing cells of the retina slowly degenerate, usually starting with night vision and side vision.',
    whatItIs: [
      'Retinitis pigmentosa is a family of genetic conditions. The rod cells, which work in dim light and give side vision, are usually affected first, followed later by the cone cells that give central and color vision.',
      'It progresses slowly over many years and can be inherited in different ways. It is sometimes part of a wider syndrome, such as Usher syndrome, which also affects hearing.',
    ],
    symptoms: [
      'Difficulty seeing in dim light or at night, often the first sign',
      'Gradual narrowing of side vision (tunnel vision)',
      'Difficulty adjusting between light and dark',
      'Later, problems with central vision and glare',
    ],
    riskFactors: ['A family history of retinitis pigmentosa or other inherited retinal disease'],
    diagnosis:
      'A dilated retinal examination, visual field testing, an electrical test of retinal function (electroretinogram), OCT, autofluorescence imaging and genetic testing.',
    treatment:
      'Most types have no cure yet. Low-vision aids, mobility training and support services help people make the most of their sight. Complications such as cataract and macular swelling can be treated. A gene therapy is approved for one specific genetic type (RPE65), and many clinical trials are under way. Genetic counseling helps families understand inheritance.',
    urgency: {
      level: 'routine',
      text: 'Not usually urgent. Arrange an assessment with an eye care professional, who may refer you to a specialist in inherited retinal disease. A sudden loss of vision, or a sudden dark or distorted spot in your central vision, needs same-day eye care.',
    },
    aiLooksFor:
      'Dark "bone spicule" pigment clumps in the mid-periphery of the retina, narrowed blood vessels and a pale, waxy optic disc.',
    imageLimit:
      'The changes usually start in the mid-periphery of the retina, at the edge of or outside a standard photo, and early disease or types with little pigment can look normal. Confirming it needs visual field testing, an electrical test of the retina (electroretinogram) and often genetic testing. A Low result does not rule out retinitis pigmentosa, especially if you have poor night vision or a family history of it.',
    sources: [
      { publisher: 'National Eye Institute (US)', title: 'Retinitis pigmentosa', url: 'https://www.nei.nih.gov/eye-health-information/eye-conditions-and-diseases/retinitis-pigmentosa' },
      { publisher: 'American Academy of Ophthalmology', title: 'What is retinitis pigmentosa?', url: 'https://www.aao.org/eye-health/diseases/what-is-retinitis-pigmentosa' },
      { publisher: 'RNIB (UK)', title: 'Retinitis pigmentosa and inherited retinal dystrophies', url: 'https://www.rnib.org.uk/your-eyes/eye-conditions-az/retinitis-pigmentosa/' },
    ],
  },
  {
    key: 'cscr',
    modality: 'fundus',
    title: 'Central serous chorioretinopathy',
    aka: ['CSCR', 'CSC', 'central serous retinopathy'],
    summary:
      'A blister of fluid that forms under the central retina, causing blurred or distorted central vision. It often settles on its own, but it can come back.',
    whatItIs: [
      'Fluid leaks from the layer of blood vessels under the retina (the choroid) and collects under the macula, lifting it like a small blister.',
      'Many episodes clear up on their own within a few months. Some people have repeated episodes or a long-lasting (chronic) form that can slowly affect vision.',
    ],
    symptoms: [
      'Blurred or dim central vision, usually in one eye',
      'Straight lines looking bent',
      'Objects looking smaller than they are',
      'A grey or dark patch in the center of vision',
    ],
    riskFactors: [
      'Steroid medicines in any form (tablets, injections, inhalers, nasal sprays or skin creams)',
      'Psychological stress',
      'Male sex, typically between 20 and 50 years old',
      'Pregnancy',
      'Obstructive sleep apnea',
    ],
    diagnosis:
      'An OCT scan, which shows fluid under the retina clearly, often with fluorescein or indocyanine green angiography to find the leak.',
    treatment:
      'Often observation, because many cases resolve without treatment. If steroids may be the trigger, the prescribing doctor can advise whether they can safely be reduced; do not stop them on your own. Persistent cases may be treated with photodynamic therapy or laser.',
    urgency: {
      level: 'soon',
      when: 'by an eye care professional within one to two weeks',
      title: 'See an eye care professional within one to two weeks',
      text: 'See an eye care professional within one to two weeks to confirm the cause. If your central vision has suddenly become blurred or distorted, or you notice a new dark patch in it, seek same-day eye care instead, to rule out conditions such as wet AMD that need treatment straight away.',
    },
    aiLooksFor:
      'A round, slightly raised area or altered reflection at the macula, and pigment changes left by earlier episodes.',
    imageLimit: 'Central serous chorioretinopathy can be subtle on a photo and is usually much easier to see on an OCT scan.',
    sources: [
      { publisher: 'American Academy of Ophthalmology', title: 'What is central serous chorioretinopathy?', url: 'https://www.aao.org/eye-health/diseases/what-is-central-serous-retinopathy' },
      { publisher: 'RNIB (UK)', title: 'Central serous retinopathy (CSR)', url: 'https://www.rnib.org.uk/your-eyes/eye-conditions-az/central-serous-retinopathy-csr/' },
    ],
  },
  {
    key: 'macular_scar',
    modality: 'fundus',
    title: 'Macular scar',
    aka: ['disciform scar', 'chorioretinal scar'],
    summary:
      'Scar tissue at the macula, the center of the retina, left by earlier disease such as wet AMD, infection, inflammation or injury.',
    whatItIs: [
      'A scar forms when the retina heals after damage. Common causes include old wet AMD, infections such as toxoplasmosis, inflammation, injury and high myopia.',
      'Because the macula provides detailed central vision, a scar there usually leaves a fixed blurred or missing spot in the center of vision, while side vision stays normal.',
    ],
    symptoms: [
      'A fixed blind or blurred spot in the center of vision',
      'Distortion of straight lines',
      'Difficulty reading or recognizing faces',
    ],
    riskFactors: ['Depend on the cause: wet AMD, infections or inflammation of the retina, eye injury and high myopia'],
    diagnosis:
      'A dilated retinal examination and an OCT scan, sometimes with angiography to check whether the underlying disease is still active.',
    treatment:
      'An established scar cannot be reversed. Treatment targets any disease that is still active, for example anti-VEGF injections for active blood vessel growth or medicines for infection. Low-vision aids and rehabilitation help with daily tasks.',
    urgency: {
      level: 'soon',
      text: 'See an eye care professional within a few weeks to check whether the disease that caused the scar is still active; long-standing, stable scars then need routine follow-up. A sudden change in your central vision, such as a new dark or distorted spot, needs same-day eye care, because active disease such as wet AMD needs prompt treatment.',
    },
    aiLooksFor: 'A well-defined white, grey or darkly pigmented patch at or near the center of the retina.',
    imageLimit:
      'A photo cannot show whether the disease that caused a scar is still active, for example leaking blood vessels under it: that needs an OCT scan and an examination. Small or faint scars can be missed, and other pale or pigmented patches can look like scars. A Low result does not rule out a scar or active disease at the macula.',
    sources: [
      { publisher: 'National Eye Institute (US)', title: 'Age-related macular degeneration', url: 'https://www.nei.nih.gov/eye-health-information/eye-conditions-and-diseases/age-related-macular-degeneration', note: 'wet AMD is a common cause of macular scars' },
      { publisher: 'American Academy of Ophthalmology', title: 'What is toxoplasmosis?', url: 'https://www.aao.org/eye-health/diseases/what-is-toxoplasmosis', note: 'an infection that can scar the retina' },
      { publisher: 'American Academy of Ophthalmology', title: 'Pathologic myopia', url: 'https://www.aao.org/eye-health/diseases/pathologic-myopia', note: 'high myopia can also leave scars at the macula' },
    ],
  },
]

// ---------------------------------------------------------------------------
// OCT conditions
// ---------------------------------------------------------------------------

const oct: ConditionContent[] = [
  {
    key: 'cnv',
    modality: 'oct',
    title: 'Choroidal neovascularization (wet AMD)',
    aka: ['CNV', 'macular neovascularization', 'wet AMD', 'neovascular AMD'],
    summary:
      'Abnormal new blood vessels growing under the retina that leak fluid or blood. Most often caused by wet AMD; it can damage central vision quickly and needs prompt treatment.',
    whatItIs: [
      'Fragile new blood vessels grow from the choroid, the layer under the retina, into the space under or within the retina. They leak fluid and blood, which lifts and damages the macula.',
      'The most common cause is wet age-related macular degeneration. It can also occur with high myopia and some inflammatory conditions.',
    ],
    symptoms: [
      'Sudden or quickly worsening blurred central vision',
      'Straight lines looking wavy or bent',
      'A dark or empty spot in the center of vision',
    ],
    riskFactors: [
      'Age-related macular degeneration (age over 50, smoking, family history)',
      'High short-sightedness (myopia)',
      'Some inflammatory eye conditions',
    ],
    diagnosis: 'An OCT scan, often with OCT angiography or fluorescein angiography to show the abnormal vessels.',
    treatment:
      'Injections of anti-VEGF medicines into the eye, usually repeated over months to years. Treatment started early preserves more vision.',
    urgency: {
      level: 'prompt',
      text: 'See an eye care professional within days. Wet AMD is one of the eye conditions where a short delay in treatment can cost vision. If your central vision has suddenly become blurred or distorted, or you notice a new dark spot in it, seek same-day eye care.',
    },
    aiLooksFor:
      'Fluid within or under the retina, an irregular or lifted retinal pigment epithelium (the dark band at the base of the retina), and grey or bright material under the retina.',
    imageLimit:
      'A single B-scan shows one slice through the macula, so abnormal vessels or fluid outside that slice can be missed, and a scan alone does not show blood flow (OCT angiography or fluorescein angiography does). A Low result does not rule out wet AMD: new distortion or a new dark spot in your central vision needs same-day eye care whatever the result.',
    sources: [
      { publisher: 'American Academy of Ophthalmology', title: 'What are macular neovascular membranes (MNV)?', url: 'https://www.aao.org/eye-health/diseases/choroidal-neovascular-membranes' },
      { publisher: 'National Eye Institute (US)', title: 'Age-related macular degeneration', url: 'https://www.nei.nih.gov/eye-health-information/eye-conditions-and-diseases/age-related-macular-degeneration' },
      { publisher: 'NHS (UK)', title: 'Age-related macular degeneration (AMD)', url: 'https://www.nhs.uk/conditions/age-related-macular-degeneration-amd/' },
    ],
  },
  {
    key: 'drusen',
    modality: 'oct',
    title: 'Drusen (early / intermediate AMD)',
    aka: ['dry AMD', 'early AMD'],
    summary:
      'Small deposits under the retina. A few small drusen are common with age; larger or numerous drusen are the hallmark of early and intermediate dry AMD.',
    whatItIs: [
      'Drusen are yellowish deposits of fats and proteins that build up between the retina and the layer beneath it. Small, scattered drusen are common in older adults and often harmless.',
      'Larger and more numerous drusen are a sign of early or intermediate age-related macular degeneration and raise the risk of developing late AMD (wet AMD or geographic atrophy).',
    ],
    symptoms: [
      'Usually none',
      'Sometimes mild blurring or needing more light to read',
      'Later, distortion of straight lines',
    ],
    riskFactors: ['Age over 50', 'Smoking', 'Family history of AMD', 'European ancestry'],
    diagnosis: 'A dilated retinal examination, retinal photographs and an OCT scan.',
    treatment:
      'Drusen themselves are not treated. Stopping smoking, a healthy diet rich in leafy green vegetables and fish, and, for intermediate AMD, the AREDS2 supplement formula when advised by an eye care professional can lower the risk of progression. Regular checks and home monitoring with an Amsler grid catch wet AMD early.',
    urgency: {
      level: 'routine',
      text: 'Arrange a routine eye examination. If you notice new or sudden distortion, a sudden dark spot or a new loss of central vision, seek same-day eye care, because these can be signs of wet AMD.',
    },
    aiLooksFor: 'Bumps and small mounds in the retinal pigment epithelium line at the base of the retina.',
    imageLimit:
      'A single B-scan shows one slice through the macula, so drusen elsewhere can be missed, and one slice cannot show how many drusen there are or how large they are across the whole macula, which is what decides the stage of AMD. A Low result does not rule out early AMD.',
    sources: [
      { publisher: 'American Academy of Ophthalmology', title: 'What are drusen?', url: 'https://www.aao.org/eye-health/diseases/what-are-drusen' },
      { publisher: 'National Eye Institute (US)', title: 'Age-related macular degeneration', url: 'https://www.nei.nih.gov/eye-health-information/eye-conditions-and-diseases/age-related-macular-degeneration' },
    ],
  },
  {
    key: 'dme',
    modality: 'oct',
    title: 'Diabetic macular edema',
    aka: ['DME', 'diabetic maculopathy'],
    summary:
      'Swelling of the central retina caused by fluid leaking from blood vessels damaged by diabetes. It is the most common cause of vision loss in people with diabetes and is treatable.',
    whatItIs: [
      'In diabetic retinopathy, damaged blood vessels can leak fluid into the macula, the central part of the retina. The macula thickens and swells, which blurs central vision.',
      'Diabetic macular edema can occur at any stage of diabetic retinopathy.',
    ],
    symptoms: [
      'Blurred or wavy central vision',
      'Colors looking washed out',
      'Difficulty reading',
    ],
    symptomsNote: 'It can cause no symptoms at first, which is why OCT scans are part of diabetic eye care.',
    riskFactors: [
      'Long duration of diabetes',
      'Blood sugar that is often high',
      'High blood pressure and high cholesterol',
      'Kidney disease',
      'Pregnancy in people with diabetes',
    ],
    diagnosis: 'An OCT scan, which measures retinal thickness and shows fluid, together with a retinal examination and sometimes fluorescein angiography.',
    treatment:
      'Anti-VEGF injections into the eye are the usual first treatment when the center of the macula is involved. Steroid implants and laser treatment are other options. Control of blood sugar, blood pressure and cholesterol remains essential.',
    urgency: {
      level: 'soon',
      text: 'See an eye care professional within a few weeks, or sooner if your vision has got worse. A sudden loss of vision, or a sudden dark or distorted spot in your central vision, needs same-day eye care.',
    },
    aiLooksFor:
      'A thickened retina, dark cyst-like pockets of fluid within the retina, fluid under the retina, and small bright spots (exudates).',
    imageLimit:
      'A single B-scan shows one slice through the macula, so swelling away from that slice can be missed, and the model does not measure retinal thickness the way the thickness map of an OCT device does. It also cannot tell swelling caused by diabetes from swelling with other causes, such as a vein occlusion. A Low result does not rule out diabetic macular edema: keep up your diabetic eye checks.',
    sources: [
      { publisher: 'National Eye Institute (US)', title: 'Macular edema', url: 'https://www.nei.nih.gov/eye-health-information/eye-conditions-and-diseases/macular-edema' },
      { publisher: 'American Academy of Ophthalmology', title: 'What is macular edema?', url: 'https://www.aao.org/eye-health/diseases/what-is-macular-edema' },
      { publisher: 'NHS (UK)', title: 'Diabetic retinopathy', url: 'https://www.nhs.uk/conditions/diabetic-retinopathy/' },
    ],
  },
  {
    key: 'erm',
    modality: 'oct',
    title: 'Epiretinal membrane',
    aka: ['ERM', 'macular pucker', 'cellophane maculopathy'],
    summary:
      'A thin, transparent layer of scar-like tissue on the surface of the macula that can wrinkle the retina. Often mild and only monitored.',
    whatItIs: [
      'An epiretinal membrane is a thin sheet of tissue that grows on the inner surface of the retina over the macula. When it contracts it can wrinkle or pucker the retina underneath.',
      'It is most often related to normal aging of the vitreous gel, but it can also follow eye surgery, retinal tears, inflammation or other retinal diseases.',
    ],
    symptoms: [
      'Often none, or mild blurring',
      'Straight lines looking wavy',
      'Objects looking larger or smaller than they are',
      'Double vision in the affected eye',
    ],
    riskFactors: [
      'Age over 50',
      'Separation of the vitreous gel from the retina (posterior vitreous detachment)',
      'Previous eye surgery, retinal tear or detachment',
      'Eye inflammation, diabetic retinopathy or retinal vein occlusion',
    ],
    diagnosis: 'An OCT scan shows the membrane and the wrinkling clearly; a dilated retinal examination confirms it.',
    treatment:
      'Mild membranes are monitored. If distortion or blur interferes with daily life, surgery (vitrectomy with membrane peeling) can remove it.',
    urgency: {
      level: 'routine',
      text: 'Not usually urgent: arrange a routine eye examination. A sudden loss or marked worsening of vision, or a new dark or distorted spot in your central vision, needs same-day eye care.',
    },
    aiLooksFor:
      'A bright line on the inner surface of the retina, wrinkling of the retinal surface, thickening, and loss of the normal central dip of the fovea.',
    imageLimit: 'Mild membranes are common and often cause no symptoms. A scan cannot tell how much a membrane affects your vision.',
    sources: [
      { publisher: 'National Eye Institute (US)', title: 'Macular pucker', url: 'https://www.nei.nih.gov/eye-health-information/eye-conditions-and-diseases/macular-pucker' },
      { publisher: 'American Academy of Ophthalmology', title: 'What is a macular pucker?', url: 'https://www.aao.org/eye-health/diseases/what-is-macular-pucker' },
      { publisher: 'RNIB (UK)', title: 'Epiretinal membrane', url: 'https://www.rnib.org.uk/your-eyes/eye-conditions-az/epiretinal-membrane/' },
    ],
  },
  {
    key: 'rvo',
    modality: 'oct',
    title: 'Retinal vein occlusion (macular edema)',
    aka: ['RVO', 'macular edema from vein occlusion'],
    summary:
      'Swelling of the central retina caused by a blocked retinal vein. It typically causes sudden, painless blurring in one eye and is treatable.',
    whatItIs: [
      'When a retinal vein is blocked, blood and fluid back up and leak into the retina. On OCT, the main finding is swelling of the macula with pockets of fluid (macular edema), which is what reduces vision.',
      'On a single scan this swelling can look similar to diabetic macular edema, so the history and a retinal photo help tell them apart.',
    ],
    symptoms: [
      'Sudden, painless blurring of vision in one eye',
      'Distortion of central vision',
      'Loss of part of the field of vision',
    ],
    riskFactors: [
      'Age over 50',
      'High blood pressure',
      'Diabetes',
      'High cholesterol',
      'Glaucoma or raised eye pressure',
      'Smoking',
    ],
    diagnosis:
      'An OCT scan and a dilated retinal examination, sometimes with fluorescein angiography, plus checks of blood pressure, blood sugar and cholesterol.',
    treatment:
      'Anti-VEGF or steroid injections into the eye reduce the swelling. Managing blood pressure and other blood vessel risk factors is also important.',
    urgency: {
      level: 'prompt',
      text: 'See an eye care professional within days. If your vision has suddenly dropped, seek same-day care.',
    },
    aiLooksFor: 'Cyst-like fluid spaces and thickening of the central retina, sometimes with fluid under the retina.',
    imageLimit: 'On a single scan, swelling from a vein occlusion can look like diabetic macular edema. A retinal photo and the history help tell them apart.',
    sources: [
      { publisher: 'American Academy of Ophthalmology', title: 'What is central retinal vein occlusion (CRVO)?', url: 'https://www.aao.org/eye-health/diseases/what-is-central-retinal-vein-occlusion' },
      { publisher: 'American Academy of Ophthalmology', title: 'What is branch retinal vein occlusion (BRVO)?', url: 'https://www.aao.org/eye-health/diseases/what-is-branch-retinal-vein-occlusion' },
      { publisher: 'RNIB (UK)', title: 'Retinal vessel occlusion', url: 'https://www.rnib.org.uk/your-eyes/eye-conditions-az/retinal-vessel-occlusion/' },
    ],
  },
  {
    key: 'vid',
    modality: 'oct',
    title: 'Macular hole / vitreomacular traction',
    aka: ['VMT', 'vitreomacular interface disease', 'macular hole'],
    summary:
      'Problems where the vitreous gel pulls on the center of the retina (traction) or a small full-thickness hole forms in the macula. OCT is the key test.',
    whatItIs: [
      'The inside of the eye is filled with a clear gel, the vitreous. With age it shrinks and normally separates from the retina. Sometimes it stays stuck to the macula and pulls on it: vitreomacular traction.',
      'This pulling can stretch the center of the retina and open a small hole in it, a macular hole, which causes a missing or blurred spot in central vision.',
    ],
    symptoms: [
      'Blurred or distorted central vision',
      'A small missing or dark spot in the center of vision',
      'Difficulty reading',
    ],
    riskFactors: ['Age over 60', 'Female sex', 'High short-sightedness (myopia)', 'Eye injury'],
    diagnosis: 'An OCT scan shows traction and macular holes in detail and is the main test.',
    treatment:
      'Traction sometimes releases on its own and is monitored. Macular holes are usually treated with vitrectomy surgery and a gas bubble, which closes most holes, with better results when done early.',
    urgency: {
      level: 'soon',
      when: 'by an eye care professional within one to two weeks',
      title: 'See an eye care professional within one to two weeks',
      text: 'See an eye care professional within one to two weeks to confirm the finding. If you notice a new or sudden dark, missing or distorted spot in your central vision, seek same-day eye care instead: only an examination can tell a macular hole apart from conditions such as wet AMD or a retinal detachment that need treatment straight away.',
    },
    aiLooksFor:
      'The vitreous attached to and lifting the center of the retina, or a gap through the retinal layers at the fovea.',
    imageLimit: 'A single B-scan that does not pass through the center of the macula can miss a small hole or traction.',
    sources: [
      { publisher: 'National Eye Institute (US)', title: 'Macular hole', url: 'https://www.nei.nih.gov/eye-health-information/eye-conditions-and-diseases/macular-hole' },
      { publisher: 'American Academy of Ophthalmology', title: 'What is a macular hole?', url: 'https://www.aao.org/eye-health/diseases/what-is-macular-hole' },
      { publisher: 'American Academy of Ophthalmology', title: 'What is vitreomacular traction?', url: 'https://www.aao.org/eye-health/diseases/what-is-vitreomacular-traction' },
    ],
  },
]

// ---------------------------------------------------------------------------
// Lookups
// ---------------------------------------------------------------------------

function byKey(list: ConditionContent[]): Record<string, ConditionContent> {
  return Object.fromEntries(list.map((c) => [c.key, c]))
}

/** Fundus conditions keyed by manifest task key. */
export const FUNDUS_CONDITIONS: Record<string, ConditionContent> = byKey(fundus)
/** OCT conditions keyed by manifest task key. */
export const OCT_CONDITIONS: Record<string, ConditionContent> = byKey(oct)
/** Every condition, fundus first, in guide order. */
export const ALL_CONDITIONS: ConditionContent[] = [...fundus, ...oct]

/** Content for a task of a model, if the guide covers it. */
export function conditionContent(kind: ConditionModality, key: string): ConditionContent | undefined {
  const table = kind === 'fundus' ? FUNDUS_CONDITIONS : OCT_CONDITIONS
  return Object.hasOwn(table, key) ? table[key] : undefined
}

/** Short patient-friendly summary of a task, if the guide covers it. */
export function conditionSummary(kind: ConditionModality, key: string): string | undefined {
  return conditionContent(kind, key)?.summary
}

/**
 * Element id of a condition's section on /conditions. Fundus tasks use their
 * key ("rvo"); OCT tasks use their key unless a fundus condition has the same
 * key, then "oct-<key>" ("oct-rvo").
 */
export function conditionAnchor(kind: ConditionModality, key: string): string {
  if (kind === 'oct' && Object.hasOwn(FUNDUS_CONDITIONS, key)) return `oct-${key}`
  return key
}

/** Link to a condition's section in the guide, e.g. "/conditions#dr". */
export function conditionHref(kind: ConditionModality, key: string): string {
  return `/conditions#${conditionAnchor(kind, key)}`
}
