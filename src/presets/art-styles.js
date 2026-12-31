/**
 * Built-in NovelAI v5 Art Style Presets (柏宝绘同款画风预设：固定正面画师串 + 固定负面提示词).
 * Orthogonal to Storyboard Director's dynamic content prompts.
 * Order and weight blocks (`w::...::`) are preserved verbatim from curated preset definitions.
 */

export const DEFAULT_ART_STYLE_ID = 'figure_style';
export const BLANK_ART_STYLE_ID = 'none_custom';

export const BUILTIN_ART_STYLES = [
    {
        id: 'figure_style',
        name: '手办风',
        description: '细腻半写实柔光涂装、高精皮肤次表面散射与饱满立体质感（适合通用高清人物与精细服饰）。',
        builtIn: true,
        fixedPositive: [
            '3::realistic,photorealistic,hyperrealistic,realistic rendering,smooth texture,soft tone,soft color::,5::masterpiece,best quality,very aesthetic,absurdres,newest,highres,high complexity,perfect anatomy,refined rendering,ambience sense,ultra detailed,high saturation,4k,8k::,2::realistic skin,body blush,blush skin,pale skin,::,1.2::subsurface scattering::',
            '2::bm94199 ::,1.2::rhasta::,0.6::jumonji::,1.2::wlop::,1.2::blue_gk::,1.2::whyd5424 ::,1.2::yd_(orange_maru)::,1.2::gusha_s::,0.6::chamchami::,0.6::ushikani_kassen::,2::ucupumar,3D,blender_(medium)::,1.5::nixeu::,1.2::kuook::,0.6::hermityy::,-3::artist_collaboration,deformed,outline,lineart::,NSFW,uncensored,year 2025,no text,depth of field',
        ].join(', '),
        fixedNegative: [
            '3::shiny skin,glossy skin::,5::dark pussy,dark nipples,dark shadow,face shadow,unaligned breasts,rocking breasts,bouncing breasts,asymmetrical breasts::,10::3D face,realistic face::',
            'logo,watermark,too many watermarks,reference,signature,artist name,subtitles,captions,dated,artistic error,scan artifacts,jpeg artifacts,aliasing,film grain,heavy film grain,dithering,chromatic aberration,digital dissolve,halftone,screentone,artist:wlop,artist:sos_adult,artist:xinzoruo,artist:milkpanda,artist:kurukurumagical,artist collaboration,one-hour drawing challenge,Realistic nose,philtrum,nostrils,buck teeth,4koma,2koma,mutated,mutation,deformed,distorted,disfigured,bad anatomy,distorted face,poorly drawn face,ugly,bad eyes,asymmetrical eyes,cross-eyed,bad proportions,wrong body proportions,unrealistic proportions,distorted body,long neck,wrong head size,bad limbs,missing limbs,extra limbs,amputee,bad hands,malformed hands,poorly drawn hands,extra digits,fewer digits,extra fingers,fused fingers,bad leg,extra leg,distorted composition,bad perspective,multiple views,disorganized colors,unrealistic colors,unfinished,incomplete,displeasing,very displeasing,unsatisfactory,inadequate,deficient,subpar,lowres,duplicate,worst quality,bad quality,messy details,fewer details,bad portrait,bad illustration',
        ].join(', '),
    },
    {
        id: 'dark_illust',
        name: '暗调插画风',
        description: '浓厚明暗交错、柔暗氛围光影与精致二次元插画轮廓（适合权谋暗室、高反差情感与禁欲张力）。',
        builtIn: true,
        fixedPositive: [
            '0.8::artist:karei::, 2.6::artist:min (120716)::, 1.2::artist:ask_(askzy)::, 1.2::artist:yuji_(fantasia)::, -5::artist collaboration::, 0.5::artist:omone hokoma agm::, 1.1::artist:daylightallure::, -2::multiple views::',
            'year 2025, absurdres, aesthetic, colorful, best quality, 3::dim lighting::, -2::oily skin::, very aesthetic, masterpiece, no text',
            'contour deepening, high-key and low-variance brightness scale, soft light, light and dark interlaced, uncensored',
        ].join(', '),
        fixedNegative: 'lowres, artistic error, film grain, scan artifacts, worst quality, bad quality, jpeg artifacts, very displeasing, chromatic aberration, dithering, halftone, screentone, multiple views, logo, too many watermarks, negative space, blank page, white blank page, blurry, error, {{bad_anatomy}}, {bad_feet}, bad_hands, {bad_proportions}, cloned_face, cropped, {deformed}, {disfigured}, {{extra_arms}}, {extra_digit}, {{{extra_legs}}}, {{extra_limbs}}, {fewer_digits}, {fused_fingers}, ink_eyes, ink_hair, jpeg_artifacts, {{{{long_neck}}}}, low_quality, {malformed_limbs}, {{missing_arms}}, {missing_fingers}, {{missing_legs}}, {mutated_hands}, {{{mutation}}}, normal_quality, out_of_frame, owres, {{poorly_drawn_face}}, {{poorly_drawn_hands}}, {{too_many_fingers}}, {{{ugly}}}',
    },
    {
        id: 'korean_3d',
        name: '3D韩漫风',
        description: '油亮水润肌肤、高光次表面散射与 3D 光追立体厚涂（适合强烈肉感、湿热亲密与韩漫质感）。',
        builtIn: true,
        fixedPositive: [
            '1.6::artist:fellatrix::, 1.2::artist:yunsang::, artist:dk.senie, {{artist:rhasta}}, artist:meion, artist:mustblove, artist:senri_gan, artist:efto, artist:alna, artist:kantan, artist:dishwasher1910, artist:yd (orange maru), artist:kim hyung tae, artist:yapo(croquis side), nsfw',
            'shiny skin, oiled skin',
            '3::3d::, 1.7::blender_(medium), photorealistic::',
            '1.5::expert shading, fully rendered, highly finished, anatomical shading::',
            '1.5::real skin emphasis, highres textured skin, highly detailed skin, highres textured body, highly detailed body, high-res face, highly detailed face, subsurface scattering, ray tracing::',
            '0.8::moist skin::, 4::no text::, 20::best quality, absurdres, very aesthetic, masterpiece::, -2::cel shading::',
            '4::ray tracing, dynamic lighting, refined rendering, depth of field, ambience sense, detailed light, extremely light, beautiful detailed lighting, perfect lighting, best shadow, detailed shadow::',
            'rating:general, best quality, very aesthetic, absurdres',
        ].join(', '),
        fixedNegative: 'blurry, lowres, error, film grain, scan artifacts, worst quality, bad quality, jpeg artifacts, very displeasing, chromatic aberration, logo, dated, signature, multiple views, malformed limbs, bad proportions, bad anatomy, bad hands, text, missing fingers, extra digit, fewer digits, cropped, normal quality, watermark, username, missing arms, long neck, humpbacked, poorly drawn hands, deformed, bad face, mutation, unclear eyes, mutated hands and fingers, malformed mutated, disfigured, too many fingers, ugly, missing limbs, artist name',
    },
    {
        id: 'silk_fetish',
        name: '魔改丝足母猪风',
        description: '商业级高精成人日漫厚涂画师混合串，强调肉感曲线、丝袜光泽与强烈情色表现力。',
        builtIn: true,
        fixedPositive: [
            '-4.0::artist collaboration::, 1.35::artist:oda_non, artist:hiro_neisan, artist:hirune_(imomonono)::, 1.5::artist:bunchi::, 1.6::artist:dino_(dinoartforame), artist:fuzichoco::, 1.2::artist:sos_adult::, 0.5::artist:ndgd::, 1.2::artist:shiroi_yoru::, 1.2::artist:betabeet::, 0.7::artist:takeda_hiromatsu::, 1.5::artist:ie_(raarami)::, 1.1::artist:channel_(caststation)::, 1.2::artist:akagura::, 0.95::artist:saintshiro::, 0.8::artist:mochirong::',
            '2.5::year 2025, illustration, official art, nsfw, masterpiece, best quality, absurdres, very detailed illustration::',
            'very aesthetic, no text',
        ].join(', '),
        fixedNegative: 'dairi, kanon (kurogane knights), rui (sugar3), 0.5::kou hiyoyo::, -0.5::ningen mame::, anatomical nonsense, bad anatomy, bad proportions, bad hands, bad feet, extra digits, missing finger, wrong hand, wrong feet, no toes, missing limbs, fused body parts, deformed, bad perspective, sketch, lineart, 0.4::flat color::, bold lines, 2.5::multiple views, comic, 4koma, 2koma, split screen, grid, upscaled, watermark, copyright notice, speech bubble, text, title text, logo, signature, username::, chibi, ai-generated, lowres, artistic error, film grain, scan artifacts, worst quality, bad quality, jpeg artifacts, very displeasing, ugly, chromatic aberration, dithering, halftone, screentone, too many watermarks, negative space, blank page, blurry, glitch, -1.2::simple face::, bad illustration, bad portrait, amateur, unfinished, fewer details, vertical lines, vertical banding, disorganized colors, mutation, distorted, disfigured, asymmetrical face, bad eyes, cloudy eyes, blank eyes, unnatural hair, bad limb, bad hand structure, extra hands, fewer digits, bad legs, extra legs, amputee, dated, old, doll, anthro, furry, distorted composition, turnaround, variant set, large variant set, reference, text-only page',
    },
    {
        id: 'oil_realistic',
        name: '油画写实风',
        description: '电影级写实光影、哑光细腻亚洲真人肌理与厚重油画摄影氛围（适合偏写实/暗黑戏剧感场景）。',
        builtIn: true,
        fixedPositive: [
            '1.35::artist:ruanjia, artist:lyashu::,0.6::artist:jvn, artist:modare::,0.85::artist:jiaopiupiu::,0.65::artist:nixeu, artist:booger_wang::, 0.15::wlop::, 0.65::guweiz::,10::ultra-detailed, highres::',
            '4.5::raw photo, photorealistic, real person photography::, 4k, year2026, year2025, DLR photo, high-end fashion photography, award-winning photography, kodak portra 400, 85mm lens, f/1.4, sharp focus, depth of field, ray tracing, subsurface scattering, lifelike hair strands, natural body proportions, 0.25::visible veins, blue veins::, soft reflection, 1.2::oil-free skin::, fair skin, realistic skin color, 0.8::subtle skin texture::, matte skin, 1.1::real person, realistic facial features, beautiful asian face, realistic face, detailed face::',
            'indoor lighting, natural light, realistic lighting, soft facial lighting, diffused lighting, counter-shading, volumetric lighting, chiaroscuro, cinematic lighting, dramatic atmospheric shadows, high contrast, 1.5::simple background::',
        ].join(', '),
        fixedNegative: [
            '5.0::ugly, ugly face, bad face, poorly drawn face, bad ugly skin::, 2.6::lowres, worst quality, bad quality, jpeg artifacts, very displeasing ::',
            '2.4::plastic skin, deformed hands, deformed feet, distorted body, unnatural body, asymmetrical limbs, floating limbs, disconnected limbs::, 2.3::chromatic aberration, dithering, halftone, screentone, multiple views, logo, too many watermarks, negative space, blank page::, 2.0::artistic error, scan artifacts, anatomical nonsense::, 1.5::western woman, western face, caucasian, glossy skin, vinyl skin::,1.4::deformed, distorted, disfigured, bad anatomy, malformed, bad hands, extra limbs, floating limbs, disconnected limbs, facial asymmetry::,1.3::wax figure, clay render, doll joint, unreal engine eyes, uncanny valley, doll, video game character, anime, manga::, 1.1::blurry, noisy, rendering artifacts, glitch::',
            'abstract, blood vessel, film grain, watermark, text, signature, username, elf ear, kanon (kurogane_knights), tsuda_nanafushi, tukiwani, mizuki_hitoshi, reference, artist name, subtitles, captions, dated, chibi, aliasing, digital dissolve, xinzoruo, milkpanda, kurukurumagical, artist collaboration, buck teeth, disorganized colors, unrealistic colors, displeasing, very_displeasing, unsatisfactory, inadequate, deficient, subpar, poor, crudely drawn image, upscaled, 0.5:: kou hiyoyo, ningen mame::',
        ].join(', '),
    },
    {
        id: 'refined_anime',
        name: '精致二次元风',
        description: '高精二次元美型人脸搭配立体 3D 质感服饰与柔和自然皮肤（默认偏清丽插画，可在下方按需编辑负面词）。',
        builtIn: true,
        fixedPositive: [
            'year 2025, year 2026, ::newest::,1.1::anime illustration, beautiful illustration::',
            '5::masterpiece, very aesthetic, best quality::,5::amazing quality, absurdres::',
            '3::highres::,3::high complexity, intricate details::',
            '1.1::high contrast::, masterwork, depth of field, depthness, soft lighting',
            '1.2::perfect anatomy, delicate face, beautiful face::',
            '1.3::detailed eyes, intricate iris texture, clearly defined pupils, natural eye reflections::',
            '1.65::realistic skin texture, natural skin texture, soft supple skin, plump flesh::',
            '1.3::detailed hair, hair strand details, hair depth, layered hair::',
            '5::3d background::,4.5::3D::,4::衣服3D::,-3::3D face::,-1.1::realistic face::,-3::cel shading::,-3::flat color, crudely drawn image::,-5::3D render::',
            '1.2::chromatic aberration::',
            '1.2::artist:kurono_mitsuki, artist:abpart::,1.35::artist:z3zz4 ::,0.7::artist:meion::,1.5::artist:boninit::,::artist:ask_(askzy),artist:iumu, artist:blue_gk::,0.8::artist:john_zhang, artist:xipa, artist:thirty_8ght::, 0.7::da_mao_banlangen, artist:xiujia_yihuizi::,0.7::artist:osisio::,::artist:tokkyu::',
        ].join(', '),
        fixedNegative: 'lowres, artistic error, film grain, scan artifacts, worst quality, bad quality, jpeg artifacts, very displeasing, chromatic aberration, dithering, halftone, screentone, multiple views, logo, too many watermarks, negative space, blank page, bad anatomy, bad proportions, bad hands, extra fingers, missing fingers, fused fingers, too many fingers, fewer fingers, poorly drawn hands, bad feet, extra toes, missing toes, fused toes, poorly drawn feet, extra limbs, missing limbs, fused limbs, malformed limbs, disconnected limbs, low detail, blurry, flat face, 2d face, simple face, round childish face, overly wide face, square jaw, large nose, thick lips, chibi, cartoonish proportions, flat eyes, empty eyes, triangle nose, dot nose, button nose, flat nose, pig nose, western face, european face, disproportional philtrum, out of focus, low sharpness, compression artifacts, buck teeth, Big Mouth, noise, neck abnormality, long neck, sweat, plastic skin, doll-like skin, shiny skin, photorealistic, 3d render, plastic hair, synthetic hair, wig, unnatural hair, waxy skin, airbrushed, muted colors, pale colors, flat colors, desaturated, washed out, dull colors, grayscale, monochrome, sepia, overexposed, blown highlights, harsh lighting, oversaturated, fluorescent colors, neon colors, flat lighting, subsurface scattering error, messy lineart, sketch lines, noisy lines, rough sketch, artist:nameo_(judgemasterkou), artist:gaoo_(frpjx283), artist:kanon_(kurogane_knights), artist:mizuki_hitoshi',
    },
    {
        id: BLANK_ART_STYLE_ID,
        name: '无画师预设（自定义基础质量串）',
        description: '不附带特定画师串，仅使用下方自定义固定正负面提示词与大模型动态提示词。',
        builtIn: true,
        fixedPositive: 'very aesthetic, masterpiece, no text',
        fixedNegative: 'lowres, bad anatomy, bad hands, text, error, missing fingers, extra digit, fewer digits, cropped, worst quality, low quality, normal quality, jpeg artifacts, signature, watermark, username, blurry, artist name, multiple views, comic, speech bubble',
    },
];

/**
 * Parse 柏宝绘 / NAI生图 `.txt` format (`正面画师串 ... 负面：...`) or JSON object into `{ name, fixedPositive, fixedNegative }`.
 */
export function parseArtStyleText(rawText, fallbackName = '自定义画风') {
    const trimmed = String(rawText || '').trim();
    if (!trimmed) throw new Error('画风预设内容为空');

    if (trimmed.startsWith('{')) {
        const obj = JSON.parse(trimmed);
        return {
            id: obj.id ? String(obj.id).trim() : `custom_${Date.now().toString(36)}`,
            name: String(obj.name || fallbackName).trim(),
            description: String(obj.description || '').trim(),
            fixedPositive: String(obj.fixedPositive ?? obj.positive ?? '').trim(),
            fixedNegative: String(obj.fixedNegative ?? obj.negative ?? '').trim(),
            builtIn: false,
        };
    }

    const lines = trimmed.replace(/^\uFEFF/, '').split(/\r?\n/);
    const posLines = [];
    const negLines = [];
    let mode = 'pos';

    for (const raw of lines) {
        const line = raw.trim();
        if (!line) continue;
        if (/^正面/.test(line)) {
            mode = 'pos';
            const rest = line.replace(/^正面[\s画师串提示词:：]*/, '').trim().replace(/,+$/, '');
            if (rest) posLines.push(rest);
            continue;
        }
        if (/^负面/.test(line)) {
            mode = 'neg';
            const rest = line.replace(/^负面[\s画师串提示词:：]*/, '').trim().replace(/,+$/, '');
            if (rest) negLines.push(rest);
            continue;
        }
        const cleaned = line.replace(/,+$/, '').trim();
        if (!cleaned) continue;
        if (mode === 'pos') posLines.push(cleaned);
        else negLines.push(cleaned);
    }

    return {
        id: `custom_${Date.now().toString(36)}`,
        name: String(fallbackName).trim() || '自定义画风',
        description: '从柏宝绘 TXT 格式导入的自定义画风预设',
        fixedPositive: posLines.join(', '),
        fixedNegative: negLines.join(', '),
        builtIn: false,
    };
}

export function listArtStylePresets(storyboardSettings) {
    const sb = storyboardSettings || {};
    const overrides = sb.artStyleOverrides || {};
    const customs = Array.isArray(sb.customArtStyles) ? sb.customArtStyles : [];

    const builtins = BUILTIN_ART_STYLES.map((base) => {
        const ov = overrides[base.id];
        if (!ov) return { ...base };
        return {
            ...base,
            fixedPositive: ov.fixedPositive !== undefined ? ov.fixedPositive : base.fixedPositive,
            fixedNegative: ov.fixedNegative !== undefined ? ov.fixedNegative : base.fixedNegative,
            isOverridden: true,
        };
    });

    const normalizedCustoms = customs
        .filter((c) => c && c.id && c.name)
        .map((c) => ({
            id: String(c.id),
            name: String(c.name),
            description: String(c.description || ''),
            fixedPositive: String(c.fixedPositive || ''),
            fixedNegative: String(c.fixedNegative || ''),
            builtIn: false,
        }));

    return [...builtins, ...normalizedCustoms];
}

export function getActiveArtStylePreset(storyboardSettings) {
    const sb = storyboardSettings || {};
    const all = listArtStylePresets(sb);
    const wanted = sb.activeArtStyleId || DEFAULT_ART_STYLE_ID;
    return all.find((p) => p.id === wanted) || all[0];
}

export function getBuiltinArtStyleById(id) {
    return BUILTIN_ART_STYLES.find((p) => p.id === id) || null;
}

export function updateArtStylePresetContent(storyboardSettings, id, { fixedPositive, fixedNegative, name, description }) {
    if (!storyboardSettings) return;
    const builtin = getBuiltinArtStyleById(id);
    if (builtin) {
        if (!storyboardSettings.artStyleOverrides) storyboardSettings.artStyleOverrides = {};
        storyboardSettings.artStyleOverrides[id] = {
            fixedPositive: fixedPositive !== undefined ? String(fixedPositive) : builtin.fixedPositive,
            fixedNegative: fixedNegative !== undefined ? String(fixedNegative) : builtin.fixedNegative,
        };
        return;
    }
    if (!Array.isArray(storyboardSettings.customArtStyles)) storyboardSettings.customArtStyles = [];
    const idx = storyboardSettings.customArtStyles.findIndex((c) => c.id === id);
    if (idx >= 0) {
        const cur = storyboardSettings.customArtStyles[idx];
        storyboardSettings.customArtStyles[idx] = {
            ...cur,
            name: name !== undefined ? String(name).trim() || cur.name : cur.name,
            description: description !== undefined ? String(description) : cur.description,
            fixedPositive: fixedPositive !== undefined ? String(fixedPositive) : cur.fixedPositive,
            fixedNegative: fixedNegative !== undefined ? String(fixedNegative) : cur.fixedNegative,
        };
    }
}

export function upsertCustomArtStylePreset(storyboardSettings, preset) {
    if (!storyboardSettings || !preset?.name) throw new Error('画风预设缺少名称');
    if (!Array.isArray(storyboardSettings.customArtStyles)) storyboardSettings.customArtStyles = [];
    const clean = {
        id: String(preset.id || `custom_${Date.now().toString(36)}`).trim(),
        name: String(preset.name).trim(),
        description: String(preset.description || '').trim(),
        fixedPositive: String(preset.fixedPositive || '').trim(),
        fixedNegative: String(preset.fixedNegative || '').trim(),
        builtIn: false,
    };
    const idx = storyboardSettings.customArtStyles.findIndex((c) => c.id === clean.id);
    if (idx >= 0) storyboardSettings.customArtStyles[idx] = clean;
    else storyboardSettings.customArtStyles.push(clean);
    storyboardSettings.activeArtStyleId = clean.id;
    return clean;
}

export function deleteOrResetArtStylePreset(storyboardSettings, id) {
    if (!storyboardSettings) return;
    if (getBuiltinArtStyleById(id)) {
        if (storyboardSettings.artStyleOverrides) delete storyboardSettings.artStyleOverrides[id];
        return;
    }
    if (Array.isArray(storyboardSettings.customArtStyles)) {
        storyboardSettings.customArtStyles = storyboardSettings.customArtStyles.filter((c) => c.id !== id);
    }
    if (storyboardSettings.activeArtStyleId === id) {
        storyboardSettings.activeArtStyleId = DEFAULT_ART_STYLE_ID;
    }
}
