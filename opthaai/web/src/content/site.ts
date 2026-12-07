/**
 * Site-wide content: contact, last-updated dates, audience lists, data source
 * citations and open source acknowledgements.
 *
 * Do not invent personal details: the creator is credited only as
 * "Dr. Saad Islam". Set CONTACT_EMAIL once a public address exists.
 *
 * By Dr. Saad Islam
 */

/** Public contact address for privacy and general questions; null until one is published. */
export const CONTACT_EMAIL: string | null = null

/** Date shown on the privacy page and the terms (update when the text changes). */
export const POLICY_LAST_UPDATED = '7 December 2026'

/** Who OpthaAI is and is not for (Home). */
export const AUDIENCE_FOR: string[] = [
  'People who already have a retinal photo or OCT scan from an eye clinic and want to learn what it may show, and which questions to ask their eye care professional',
  'Students and trainees learning to recognize retinal disease',
  'Clinicians, educators and researchers exploring how AI screening tools behave (not for clinical decisions)',
  'Anyone curious about how medical AI can run privately in a web browser',
]

export const AUDIENCE_NOT_FOR: string[] = [
  'Emergencies: sudden vision loss, flashes, new floaters, a curtain over your vision or eye pain need emergency care now',
  'Children: the models were trained on images of adults',
  'Ordinary photos of the eye (the colored iris, the white of the eye or the eyelids): the models need images of the retina',
  'Replacing an eye examination, a diabetic eye screening program or any treatment decision',
]

export interface Citation {
  /** Short name, e.g. "IDRiD". */
  name: string
  /** What it provided. */
  role: string
  /** Formatted reference. */
  reference: string
  url: string
  license?: string
}

/**
 * Public datasets the models were trained or tested on (kept in line with
 * training/make_manifest.py DATASETS and training/download.py; the Models page
 * lists the datasets of the installed model version from the manifest).
 */
export const DATA_CITATIONS: Citation[] = [
  {
    name: 'ODIR-5K',
    role: 'Color fundus photos with multi-disease labels (left and right eyes of about 5,000 patients)',
    reference:
      'Ocular Disease Intelligent Recognition (ODIR-2019) challenge dataset. Peking University and Shanggong Medical Technology Co., Ltd., 2019.',
    url: 'https://odir2019.grand-challenge.org/',
  },
  {
    name: 'RFMiD',
    role: 'Color fundus photos labeled for many retinal diseases',
    reference:
      'Pachade S, Porwal P, Thulkar D, et al. Retinal Fundus Multi-Disease Image Dataset (RFMiD): a dataset for multi-disease detection research. Data. 2021;6(2):14.',
    url: 'https://doi.org/10.3390/data6020014',
    license: 'CC BY 4.0',
  },
  {
    name: 'APTOS 2019',
    role: 'Color fundus photos graded for diabetic retinopathy severity',
    reference: 'APTOS 2019 Blindness Detection. Asia Pacific Tele-Ophthalmology Society, Kaggle competition, 2019.',
    url: 'https://www.kaggle.com/c/aptos2019-blindness-detection',
  },
  {
    name: 'EyePACS',
    role: 'Color fundus photos graded for diabetic retinopathy severity (a subset)',
    reference: 'Diabetic Retinopathy Detection. EyePACS and the California Healthcare Foundation, Kaggle competition, 2015.',
    url: 'https://www.kaggle.com/c/diabetic-retinopathy-detection',
  },
  {
    name: 'IDRiD',
    role: 'Color fundus photos graded for diabetic retinopathy; also the source of the sample images on this site',
    reference:
      'Porwal P, Pachade S, Kamble R, et al. Indian Diabetic Retinopathy Image Dataset (IDRiD): a database for diabetic retinopathy screening research. Data. 2018;3(3):25.',
    url: 'https://doi.org/10.3390/data3030025',
    license: 'CC BY 4.0',
  },
  {
    name: 'Messidor-2',
    role: 'Color fundus photos used only as an external test set for diabetic retinopathy',
    reference:
      'Decencière E, Zhang X, Cazuguel G, et al. Feedback on a publicly distributed image database: the Messidor database. Image Analysis and Stereology. 2014;33(3):231-234. Abràmoff MD, Folk JC, Han DP, et al. Automated analysis of retinal images for detection of referable diabetic retinopathy. JAMA Ophthalmology. 2013;131(3):351-357.',
    url: 'https://www.adcis.net/en/third-party/messidor2/',
  },
  {
    name: 'Pooled glaucoma collection (EyePACS-AIROGS-light and others)',
    role: 'Color fundus photos labeled for referable glaucoma. Training images are pooled from EyePACS-Glaucoma, ODIR, G1020, ORIGA, BEH, PAPILA, HRF, REFUGE, FIVES and other public sets; validation and test images come from EyePACS-AIROGS-light',
    reference:
      'Glaucoma dataset published on Hugging Face (Nj-1111/Glaucoma_Dataset). Its validation and test images are the standardized EyePACS-AIROGS-light subset of the AIROGS challenge data: de Vente C, Vermeer KA, Jaccard N, et al. AIROGS: Artificial Intelligence for RObust Glaucoma Screening challenge. IEEE Transactions on Medical Imaging, 2024. Each component dataset carries its own terms.',
    url: 'https://huggingface.co/datasets/Nj-1111/Glaucoma_Dataset',
    license: 'CC BY 4.0 as published on the Hugging Face mirror (component datasets carry their own terms)',
  },
  {
    name: 'Multi-class color fundus collection (INFINITY project)',
    role: 'Color fundus photos of diabetic retinopathy, glaucoma, myopia, optic disc edema, retinal detachment, retinitis pigmentosa, central serous chorioretinopathy and macular scar, gathered from public sources. Its photos of the front of the eye (pterygium) help the image type check recognize images that are not of the retina',
    reference: 'Color fundus eye image collection published on Hugging Face (Peacein/color-fundus-eye) as part of the INFINITY project.',
    url: 'https://huggingface.co/datasets/Peacein/color-fundus-eye',
    license: 'Not stated by the publisher',
  },
  {
    name: 'Kermany et al. 2018 (OCT)',
    role: 'OCT B-scans labeled as choroidal neovascularization, diabetic macular edema, drusen or normal; also the source of the OCT sample images',
    reference:
      'Kermany DS, Goldbaum M, Cai W, et al. Identifying medical diagnoses and treatable diseases by image-based deep learning. Cell. 2018;172(5):1122-1131. Data: Labeled Optical Coherence Tomography (OCT) and Chest X-Ray Images for Classification, Mendeley Data.',
    url: 'https://data.mendeley.com/datasets/rscbjbr9sj/3',
    license: 'CC BY 4.0',
  },
  {
    name: 'OCTDL',
    role: 'OCT B-scans covering AMD, diabetic macular edema, epiretinal membrane, vein occlusion and vitreomacular interface disease',
    reference:
      'Kulyabin M, Zhdanov A, Nikiforova A, et al. OCTDL: Optical Coherence Tomography Dataset for image-based deep learning methods. Scientific Data. 2024;11:365.',
    url: 'https://doi.org/10.1038/s41597-024-03182-7',
    license: 'CC BY 4.0',
  },
  {
    name: 'Chest X-ray images (Kermany et al. 2018)',
    role: 'Chest X-rays used only to teach the image type check what is not an eye image',
    reference:
      'The chest X-ray part of the Kermany et al. 2018 data (see above), via the Hugging Face mirror hf-vision/chest-xray-pneumonia.',
    url: 'https://huggingface.co/datasets/hf-vision/chest-xray-pneumonia',
    license: 'CC BY 4.0',
  },
  {
    name: 'Imagenette',
    role: 'Everyday photos (a 10-class subset of ImageNet) used only to teach the image type check what is not an eye image',
    reference:
      'Howard J. Imagenette. fast.ai, 2019. Images from ImageNet: Deng J, Dong W, Socher R, et al. ImageNet: a large-scale hierarchical image database. CVPR 2009.',
    url: 'https://github.com/fastai/imagenette',
    license: 'Apache 2.0 (dataset release); the images come from ImageNet, which has its own terms of use',
  },
]

export interface SoftwareCredit {
  name: string
  role: string
  license: string
  url: string
}

/** Open source software OpthaAI is built with. */
export const SOFTWARE_CREDITS: SoftwareCredit[] = [
  { name: 'ONNX Runtime', role: 'Runs the AI models in your browser (onnxruntime-web, WebAssembly)', license: 'MIT', url: 'https://onnxruntime.ai/' },
  { name: 'PyTorch', role: 'Training the models', license: 'BSD-3-Clause', url: 'https://pytorch.org/' },
  { name: 'timm (PyTorch Image Models)', role: 'EfficientNet and MobileNet network architectures and pretrained weights', license: 'Apache-2.0', url: 'https://github.com/huggingface/pytorch-image-models' },
  { name: 'React', role: 'User interface', license: 'MIT', url: 'https://react.dev/' },
  { name: 'React Router', role: 'Page navigation', license: 'MIT', url: 'https://reactrouter.com/' },
  { name: 'Vite', role: 'Build tooling', license: 'MIT', url: 'https://vite.dev/' },
  { name: 'Tailwind CSS', role: 'Styling', license: 'MIT', url: 'https://tailwindcss.com/' },
  { name: 'Inter', role: 'Typeface (self-hosted)', license: 'SIL Open Font License 1.1', url: 'https://rsms.me/inter/' },
]
