// Real photos of stores and facades, with credit when they belong to someone else.
import { IS_PUBLIC } from './data.js'

const url = (id, v) => (IS_PUBLIC ? `photos/${id}.jpg` : `/api/photos/${id}`) + (v ? `?v=${v}` : '')
export const photoUrl = p => url(p.id, p.photo)
export const coverUrl = b => url(`cover-${b.id}`, b.cover)

/** Image to recognize the store: its photo or, if missing, the brand logo. */
export const storeImage = p => (p.photo ? photoUrl(p) : p.logo ? url(p.logo) : '')
/** Thumbnail; draws nothing if the store has neither photo nor logo. */
export const Thumbnail = ({ p }) => (storeImage(p) ? <img className={'thumb' + (p.photo ? '' : ' logo')} src={storeImage(p)} alt="" loading="lazy" /> : null)
export const GalleryThumbnail = ({ b }) => (b.cover ? <img className="thumb" src={coverUrl(b)} alt="" loading="lazy" /> : null)

/** Author and license: Creative Commons photos require showing them. */
export const PhotoCredit = ({ c }) => (c ? <p className="credit">{c.text && `${c.text} `}Foto: <a href={c.url} target="_blank" rel="noreferrer">{c.author}</a>, {c.license}{c.cropped && ', recortada'}.</p> : null)
